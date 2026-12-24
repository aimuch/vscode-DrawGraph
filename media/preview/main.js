// @ts-check
// Diagram preview: renders Mermaid in the webview, displays PlantUML SVG from the host,
// and coordinates UI display, viewport pan/zoom, and async Mermaid rendering via explicit states.
(function () {
  // @ts-ignore injected by VS Code
  const vscode = acquireVsCodeApi();
  // @ts-ignore injected by media/shared/mermaidLoader.js (only for Mermaid previews)
  const mermaidLoader = window.DrawNextMermaid;

  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  /**
   * Update a button's visible text while keeping its icon: icon buttons carry the text in a
   * `.btn-label` child, plain elements fall back to textContent.
   * @param {Element | null | undefined} el
   * @param {string | undefined} text
   */
  const setLabel = (el, text) => {
    if (!el || typeof text !== 'string') return;
    const target = el.querySelector('.btn-label');
    if (target) target.textContent = text;
    else el.textContent = text;
  };
  /** Tooltip plus accessible name for icon-only controls. @param {HTMLElement | null} el @param {string | undefined} text */
  const setTitle = (el, text) => {
    if (!el || typeof text !== 'string') return;
    el.title = text;
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
  };
  // @ts-ignore injected by media/shared/ui.js
  const { arrowNav, dropdown, commandPalette } = window.DrawNextUi;
  // @ts-ignore injected by media/preview/graph.js
  const graphLib = window.DrawNextGraph;
  const stage = $('stage');
  const canvas = $('canvas');
  const errorBox = $('error');
  const aiFixBtn = document.getElementById('aiFixBtn');
  const aiStudioBtn = document.getElementById('aiStudioBtn');
  const emptyBox = $('empty');
  const spinner = $('spinner');
  const info = $('info');
  const zoomLabel = $('zoomLabel');
  const prevItem = $('prevItem');
  const nextItem = $('nextItem');
  const bgToggle = $('bgToggle');
  const lockToggle = $('lockToggle');
  const findToggle = $('findToggle');
  const presentToggle = $('presentToggle');
  const mapToggle = $('mapToggle');
  const settingsToggle = $('settingsToggle');
  const exportMenuBtn = $('exportMenuBtn');
  const exportDropdown = $('exportDropdown');
  const findBar = $('findBar');
  const findInput = /** @type {HTMLInputElement} */ ($('findInput'));
  const findCount = $('findCount');
  const presentHud = $('presentHud');
  const laserToggleBtn = $('laserToggleBtn');
  const exitPresentBtn = $('exitPresentBtn');
  const walkthroughHud = document.getElementById('walkthroughHud');
  const stepPrevBtn = document.getElementById('stepPrevBtn');
  const stepNextBtn = document.getElementById('stepNextBtn');
  const stepPlayBtn = document.getElementById('stepPlayBtn');
  const stepCloseBtn = document.getElementById('stepCloseBtn');
  const stepCaption = document.getElementById('stepCaption');
  const laserDot = $('laserDot');
  const minimap = $('minimap');
  const minimapSvg = $('minimapSvg');
  const minimapViewport = $('minimapViewport');
  const paletteBtn = $('paletteBtn');
  const traceHud = $('traceHud');
  const traceDirection = $('traceDirection');
  const traceDeep = $('traceDeep');
  /** Floating controls that sit on top of the stage and must not pan, zoom or select. */
  const HUD_SELECTOR = '.dg-float, #minimap';
  /** Classes the preview adds to the live SVG; never part of an export. */
  const RUNTIME_CLASSES = [
    'drawnext-search-match',
    'drawnext-search-active',
    'drawnext-has-spotlight',
    'drawnext-spotlight-target',
    'drawnext-code-sync',
    'drawnext-trace-root',
    'drawnext-trace-edge',
    'drawnext-trace-dim',
  ];

  // @ts-ignore injected by media/shared/settingsDrawer.js
  const settingsDrawer = window.createDrawNextSettingsDrawer
    ? // @ts-ignore
      window.createDrawNextSettingsDrawer({
        postMessage: (m) => vscode.postMessage(m),
        onVisibilityChange: (isOpen) => settingsToggle.setAttribute('aria-pressed', isOpen ? 'true' : 'false'),
      })
    : null;

  const ds = document.body.dataset;
  /** Localized UI strings; replaced as a whole when the host switches language. @type {Record<string, string>} */
  let L = JSON.parse(ds.i18n || '{}');
  const MSG_INVALID_SVG = ds.errInvalidSvg || 'Invalid SVG received from renderer.';
  const MSG_MERMAID_LOAD = ds.errMermaidLoad || 'Mermaid library failed to load.';
  const MSG_PNG_RASTER = ds.errPngRaster || 'PNG export failed: the SVG could not be rasterized. Try exporting as SVG.';

  let pngScale = Math.max(1, Number(ds.pngScale) || 2);
  let pngTransparent = ds.pngTransparent === 'true';
  let locked = ds.locked === 'true';

  const BG_MODES = ['auto', 'light', 'dark', 'grid'];
  const MIN_ZOOM = 0.05;
  const MAX_ZOOM = 20;
  const saved = vscode.getState() || {};
  const view = {
    zoom: typeof saved.zoom === 'number' ? saved.zoom : 1,
    x: typeof saved.x === 'number' ? saved.x : 0,
    y: typeof saved.y === 'number' ? saved.y : 0,
    /** @type {'auto_fit' | 'manual'} */
    mode: saved.autoFit === false ? 'manual' : 'auto_fit',
    bg: BG_MODES.includes(saved.bg) ? saved.bg : 'auto',
    showMap: saved.showMap === true,
  };
  let natural = { width: 0, height: 0 };
  /** @type {SVGSVGElement | null} */
  let currentSvg = null;
  /** @type {Element[]} */
  let searchMatches = [];
  let activeMatchIdx = -1;
  let presentationMode = false;
  let laserActive = false;
  /** @type {Array<{ index: number, title: string, targets: string[] }>} */
  let walkthroughSteps = [];
  let walkthroughIdx = -1;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let walkthroughTimer;
  let rafId = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let persistTimer;

  /**
   * Single source of truth for preview overlay visibility (`spinner`, `errorBox`, `emptyBox`, `#canvas.stale`).
   * @type {'booting' | 'loading' | 'rendered' | 'error' | 'empty'}
   */
  let uiPhase = 'booting';
  /** Quick refreshes finish before the spinner would appear, so typing does not make it flicker. */
  const SPINNER_DELAY_MS = 200;
  /** While typing, a syntax error is only shown once it has lasted this long. */
  const LIVE_ERROR_DELAY_MS = 400;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let spinnerTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let errorTimer;

  /**
   * @param {'booting' | 'loading' | 'rendered' | 'error' | 'empty'} nextPhase
   * @param {string} [errorMessageText]
   */
  function transitionUiPhase(nextPhase, errorMessageText) {
    uiPhase = nextPhase;
    clearTimeout(spinnerTimer);
    clearTimeout(errorTimer);
    switch (nextPhase) {
      case 'booting':
        spinner.hidden = true;
        errorBox.hidden = true;
        if (aiFixBtn) aiFixBtn.hidden = true;
        emptyBox.hidden = true;
        canvas.classList.remove('stale');
        break;
      case 'loading':
        spinnerTimer = setTimeout(() => (spinner.hidden = false), SPINNER_DELAY_MS);
        emptyBox.hidden = true;
        break;
      case 'rendered':
        spinner.hidden = true;
        errorBox.hidden = true;
        if (aiFixBtn) aiFixBtn.hidden = true;
        emptyBox.hidden = true;
        canvas.classList.remove('stale');
        break;
      case 'error':
        spinner.hidden = true;
        errorBox.textContent = errorMessageText || 'Unknown error';
        errorBox.hidden = false;
        if (aiFixBtn) aiFixBtn.hidden = false;
        emptyBox.hidden = true;
        if (walkthroughHud) walkthroughHud.hidden = true;
        canvas.classList.toggle('stale', currentSvg !== null);
        break;
      case 'empty':
        spinner.hidden = true;
        errorBox.hidden = true;
        if (aiFixBtn) aiFixBtn.hidden = true;
        emptyBox.hidden = false;
        if (walkthroughHud) walkthroughHud.hidden = true;
        canvas.classList.remove('stale');
        break;
    }
  }

  function syncLockUi() {
    lockToggle.setAttribute('aria-pressed', locked ? 'true' : 'false');
    setLabel(lockToggle, locked ? L.locked : L.pin);
  }

  function syncBgUi() {
    document.body.dataset.bg = view.bg;
    const labels = { auto: L.bgAuto, light: L.bgLight, dark: L.bgDark, grid: L.bgGrid };
    setLabel(bgToggle, labels[/** @type {keyof typeof labels} */ (view.bg)] || labels.auto);
    $('bgDropdown')
      .querySelectorAll('[data-bg-mode]')
      .forEach((el) => el.setAttribute('aria-checked', String(el.getAttribute('data-bg-mode') === view.bg)));
  }

  function syncMapUi() {
    mapToggle.setAttribute('aria-pressed', view.showMap ? 'true' : 'false');
    minimap.hidden = !view.showMap || !currentSvg;
    if (view.showMap && currentSvg) {
      rebuildMinimapSvg();
      updateMinimapViewport();
    }
  }

  let minimapUrl = '';
  function rebuildMinimapSvg() {
    URL.revokeObjectURL(minimapUrl);
    const markup = natural.width && natural.height ? serializeSvg() : null;
    if (!markup) {
      minimapSvg.replaceChildren();
      return;
    }
    // An image keeps the diagram's own ids and `#id { … }` styles without clashing with the live SVG.
    minimapUrl = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.src = minimapUrl;
    minimapSvg.replaceChildren(img);
  }

  /** Where the scaled-down diagram sits inside the minimap frame. */
  function minimapGeometry() {
    const w = minimapSvg.clientWidth;
    const h = minimapSvg.clientHeight;
    const scale = Math.min(w / natural.width, h / natural.height);
    return {
      scale,
      ox: minimapSvg.offsetLeft + (w - natural.width * scale) / 2,
      oy: minimapSvg.offsetTop + (h - natural.height * scale) / 2,
    };
  }

  function updateMinimapViewport() {
    if (minimap.hidden || !natural.width || !natural.height || !view.zoom) {
      return;
    }
    const { scale, ox, oy } = minimapGeometry();
    minimapViewport.style.left = `${ox + (-view.x / view.zoom) * scale}px`;
    minimapViewport.style.top = `${oy + (-view.y / view.zoom) * scale}px`;
    minimapViewport.style.width = `${Math.max(8, (stage.clientWidth / view.zoom) * scale)}px`;
    minimapViewport.style.height = `${Math.max(8, (stage.clientHeight / view.zoom) * scale)}px`;
  }

  function persistNow() {
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer);
      persistTimer = undefined;
    }
    vscode.setState({
      uri: ds.uri,
      locked,
      zoom: view.zoom,
      x: view.x,
      y: view.y,
      autoFit: view.mode === 'auto_fit',
      bg: view.bg,
      showMap: view.showMap,
    });
  }

  function schedulePersist() {
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(persistNow, 200);
  }

  function renderTransform() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    zoomLabel.textContent = `${Math.round(view.zoom * 100)}%`;
    updateMinimapViewport();
  }

  function applyView(immediate = true) {
    if (immediate) {
      renderTransform();
    } else if (!rafId) {
      rafId = requestAnimationFrame(renderTransform);
    }
    schedulePersist();
  }

  /** @param {boolean} allowUpscale */
  function fit(allowUpscale) {
    if (!natural.width || !natural.height) {
      return;
    }
    const pad = 24;
    const sw = Math.max(stage.clientWidth - pad * 2, 10);
    const sh = Math.max(stage.clientHeight - pad * 2, 10);
    let zoom = Math.min(sw / natural.width, sh / natural.height);
    if (!allowUpscale) {
      zoom = Math.min(zoom, 1);
    }
    view.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    view.x = (stage.clientWidth - natural.width * view.zoom) / 2;
    view.y = Math.max(pad, (stage.clientHeight - natural.height * view.zoom) / 2);
    applyView(true);
  }

  /** Fills the panel width and starts at the top: the readable zoom for tall diagrams. */
  function fitWidth() {
    if (!natural.width || !natural.height) {
      return;
    }
    const pad = 24;
    view.zoom = clamp((stage.clientWidth - pad * 2) / natural.width, MIN_ZOOM, MAX_ZOOM);
    view.x = (stage.clientWidth - natural.width * view.zoom) / 2;
    view.y = Math.max(pad, (stage.clientHeight - natural.height * view.zoom) / 2);
    view.mode = 'manual';
    applyView(true);
  }

  /**
   * @param {number} zoom
   * @param {number} [cx] zoom anchor, relative to the stage
   * @param {number} [cy]
   * @param {boolean} [immediate]
   */
  function zoomTo(zoom, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2, immediate = true) {
    zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    view.x = cx - ((cx - view.x) * zoom) / view.zoom;
    view.y = cy - ((cy - view.y) * zoom) / view.zoom;
    view.zoom = zoom;
    view.mode = 'manual';
    applyView(immediate);
  }

  function clamp(/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  // ---- Rendering ---------------------------------------------------------------------

  /**
   * Parses SVG markup, strips active content and shows it.
   * @param {string} markup
   * @param {number} [startedAt] when rendering began, to report how long the refresh took
   */
  function showSvg(markup, startedAt) {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
      showError(MSG_INVALID_SVG);
      return;
    }
    svg.querySelectorAll('script, iframe, object, embed, applet, meta, base').forEach((n) => n.remove());
    for (const styleEl of svg.querySelectorAll('style')) {
      const css = styleEl.textContent || '';
      if (/@import\b|javascript:/i.test(css)) {
        styleEl.remove();
      }
    }
    for (const el of [svg, ...svg.querySelectorAll('*')]) {
      const tagName = el.nodeName.toLowerCase();
      if ((tagName === 'animate' || tagName === 'set') && /^(?:xlink:)?href$|^on/i.test(el.getAttribute('attributeName') || '')) {
        el.remove();
        continue;
      }
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        const val = attr.value.replace(/[\u0000-\u0020]+/g, '');
        if (
          name.startsWith('on') ||
          name === 'srcdoc' ||
          ((name === 'href' || name === 'xlink:href' || name === 'src' || name === 'action' || name === 'formaction') &&
            /^(?:javascript|vbscript|data:text\/html):/i.test(val))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }
    const node = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (document.importNode(svg, true)));
    canvas.replaceChildren(node);
    currentSvg = node;
    diagramGraph = null;
    natural = measure(node);
    node.setAttribute('width', String(natural.width));
    node.setAttribute('height', String(natural.height));
    node.style.maxWidth = 'none';
    node.style.width = `${natural.width}px`;
    node.style.height = `${natural.height}px`;
    transitionUiPhase('rendered');
    if (view.showMap) {
      minimap.hidden = false;
      rebuildMinimapSvg();
    } else {
      minimap.hidden = true;
    }
    if (!findBar.hidden && findInput.value.trim()) {
      runSearch(findInput.value, false);
    }
    if (walkthroughSteps.length > 0 && walkthroughIdx >= 0) {
      applyWalkthroughStep(walkthroughIdx, false);
    } else {
      updateWalkthroughHud();
    }
    if (view.mode === 'auto_fit') {
      fit(false);
    } else {
      applyView(true);
    }
    if (tracedKey) {
      // Live edits re-render the SVG: keep the selection while the node still exists.
      applyTrace(tracedKey);
    }
    vscode.postMessage({
      type: 'status',
      state: 'rendered',
      width: natural.width,
      height: natural.height,
      renderMs: startedAt === undefined ? undefined : performance.now() - startedAt,
    });
  }

  /** @param {SVGSVGElement} svg */
  function measure(svg) {
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (vb && vb.width > 0 && vb.height > 0) {
      return { width: vb.width, height: vb.height };
    }
    const w = parseFloat(svg.getAttribute('width') || '');
    const h = parseFloat(svg.getAttribute('height') || '');
    if (w > 0 && h > 0) {
      return { width: w, height: h };
    }
    try {
      const box = svg.getBBox();
      return { width: Math.max(box.width, 1), height: Math.max(box.height, 1) };
    } catch {
      return { width: 300, height: 150 };
    }
  }

  /**
   * @param {string} message
   * @param {number} [line]
   * @param {boolean} [live] typing is still going on: keep the last diagram until the error persists
   */
  function showError(message, line, live = false) {
    if (live && currentSvg && errorBox.hidden) {
      clearTimeout(spinnerTimer);
      spinner.hidden = true;
      clearTimeout(errorTimer);
      errorTimer = setTimeout(() => showError(message, line), LIVE_ERROR_DELAY_MS);
      return;
    }
    transitionUiPhase('error', message);
    vscode.postMessage({ type: 'status', state: 'error', message, line });
  }

  function showEmpty() {
    canvas.replaceChildren();
    clearTrace();
    minimapSvg.replaceChildren();
    minimap.hidden = true;
    currentSvg = null;
    diagramGraph = null;
    searchMatches = [];
    activeMatchIdx = -1;
    natural = { width: 0, height: 0 };
    transitionUiPhase('empty');
    vscode.postMessage({ type: 'status', state: 'empty' });
  }

  // ---- Search & Highlight --------------------------------------------------------------

  function clearSearchHighlights() {
    if (currentSvg) {
      currentSvg.querySelectorAll('.drawnext-search-match, .drawnext-search-active').forEach((el) => {
        el.classList.remove('drawnext-search-match', 'drawnext-search-active');
      });
    }
    searchMatches = [];
    activeMatchIdx = -1;
  }

  /** @param {Element} el */
  function centerViewportOnElement(el) {
    if (!view.zoom) {
      return;
    }
    const elRect = el.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    if (!elRect.width && !elRect.height) {
      return;
    }
    const nx = (elRect.left + elRect.width / 2 - canvasRect.left) / view.zoom;
    const ny = (elRect.top + elRect.height / 2 - canvasRect.top) / view.zoom;
    view.x = stage.clientWidth / 2 - nx * view.zoom;
    view.y = stage.clientHeight / 2 - ny * view.zoom;
    view.mode = 'manual';
    applyView(true);
  }

  /**
   * @param {string} rawQuery
   * @param {boolean} [centerActive]
   */
  function runSearch(rawQuery, centerActive = true) {
    clearSearchHighlights();
    findBar.classList.remove('no-match');
    const q = rawQuery.trim().toLowerCase();
    if (!q || !currentSvg) {
      findCount.textContent = '0/0';
      return;
    }
    const candidates = currentSvg.querySelectorAll('text, foreignObject');
    for (const el of candidates) {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (txt && txt.includes(q)) {
        el.classList.add('drawnext-search-match');
        searchMatches.push(el);
      }
    }
    if (searchMatches.length === 0) {
      findBar.classList.add('no-match');
      findCount.textContent = L.findNone;
      return;
    }
    activeMatchIdx = 0;
    searchMatches[0].classList.add('drawnext-search-active');
    findCount.textContent = `1/${searchMatches.length}`;
    if (centerActive) {
      centerViewportOnElement(searchMatches[0]);
    }
  }

  /** @param {number} delta */
  function stepSearchMatch(delta) {
    if (searchMatches.length === 0) {
      runSearch(findInput.value, true);
      return;
    }
    if (activeMatchIdx >= 0 && searchMatches[activeMatchIdx]) {
      searchMatches[activeMatchIdx].classList.remove('drawnext-search-active');
    }
    activeMatchIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
    const active = searchMatches[activeMatchIdx];
    active.classList.add('drawnext-search-active');
    findCount.textContent = `${activeMatchIdx + 1}/${searchMatches.length}`;
    centerViewportOnElement(active);
  }

  function openFindBar() {
    findBar.hidden = false;
    findToggle.setAttribute('aria-pressed', 'true');
    findInput.focus();
    findInput.select();
    if (findInput.value.trim()) {
      runSearch(findInput.value, true);
    }
  }

  function closeFindBar() {
    findBar.hidden = true;
    findToggle.setAttribute('aria-pressed', 'false');
    clearSearchHighlights();
  }

  // ---- Relation tracing ----------------------------------------------------------------

  /** Lazily recovered node/edge graph of the current SVG. @type {any} */
  let diagramGraph = null;
  let tracedKey = '';
  /** @type {'both' | 'up' | 'down'} */
  let traceMode = 'both';
  let traceFullPath = false;

  function getGraph() {
    if (!diagramGraph && currentSvg) {
      diagramGraph = graphLib.build(currentSvg);
    }
    return diagramGraph;
  }

  function clearTraceClasses() {
    currentSvg?.querySelectorAll('.drawnext-trace-root, .drawnext-trace-edge, .drawnext-trace-dim').forEach((el) => {
      el.classList.remove('drawnext-trace-root', 'drawnext-trace-edge', 'drawnext-trace-dim');
    });
  }

  function clearTrace() {
    if (!tracedKey) {
      return false;
    }
    tracedKey = '';
    traceHud.hidden = true;
    clearTraceClasses();
    return true;
  }

  /** Highlights a node with its related nodes and edges, and dims everything else. */
  function applyTrace(/** @type {string} */ key) {
    const graph = getGraph();
    const node = graph?.nodes.get(key);
    if (!node) {
      clearTrace();
      return;
    }
    tracedKey = key;
    clearTraceClasses();
    const hit = graphLib.trace(graph.edges, key, graph.directed ? traceMode : 'both', traceFullPath);
    const related = new Set([key, ...hit.up, ...hit.down]);
    const hasRelations = related.size > 1 || hit.edges.size > 0;
    if (hasRelations) {
      const litEls = new Set([...hit.edges].flatMap((edge) => edge.els));
      for (const other of graph.nodes.values()) {
        // Containers stay visible: dimming one would also dim the related nodes drawn on it.
        if (!related.has(other.key) && !other.cluster) other.el.classList.add('drawnext-trace-dim');
      }
      for (const edge of graph.edges) {
        for (const el of edge.els) el.classList.add(litEls.has(el) ? 'drawnext-trace-edge' : 'drawnext-trace-dim');
      }
    }
    node.el.classList.add('drawnext-trace-root');

    $('traceName').textContent = node.label || key;
    $('traceName').title = node.label || key;
    $('traceStats').textContent = !hasRelations
      ? L.traceNone
      : graph.directed
        ? [traceMode !== 'down' && `↑ ${hit.up.size}`, traceMode !== 'up' && `↓ ${hit.down.size}`].filter(Boolean).join('  ')
        : L.traceLinked.replace('{0}', String(related.size - 1));
    traceDirection.hidden = !graph.directed;
    traceDirection.querySelectorAll('[data-direction]').forEach((el) => {
      el.setAttribute('aria-checked', String(el.getAttribute('data-direction') === traceMode));
    });
    traceNav.sync();
    traceDeep.setAttribute('aria-pressed', String(traceFullPath));
    // Keep the controls while a narrower direction is empty, so the user can switch back.
    $('traceControls').hidden = !graph.edges.some((/** @type {any} */ e) => e.from === key || e.to === key);
    traceHud.hidden = false;
  }

  /** @param {Element} target @returns {string} */
  function nodeKeyAt(target) {
    const graph = getGraph();
    return graph && graph.edges.length > 0 ? graph.keyAt(target) : '';
  }

  const traceNav = arrowNav(traceDirection, '[role="radio"]', { selectedAttr: 'aria-checked', activate: true });
  traceDirection.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-direction]') : null;
    if (btn) {
      traceMode = /** @type {'both' | 'up' | 'down'} */ (btn.getAttribute('data-direction'));
      applyTrace(tracedKey);
    }
  });
  traceDeep.addEventListener('click', () => {
    traceFullPath = !traceFullPath;
    applyTrace(tracedKey);
  });
  $('traceClear').addEventListener('click', () => clearTrace());
  $('traceSource').addEventListener('click', () => {
    vscode.postMessage({ type: 'openSource', label: $('traceName').textContent || '' });
  });

  // ---- Presentation, Spotlight & Laser Pointer -----------------------------------------

  function clearSpotlight() {
    if (!currentSvg) {
      return false;
    }
    const had = currentSvg.classList.contains('drawnext-has-spotlight');
    currentSvg.classList.remove('drawnext-has-spotlight');
    currentSvg.querySelectorAll('.drawnext-spotlight-target').forEach((el) => {
      el.classList.remove('drawnext-spotlight-target');
    });
    return had;
  }

  /** @param {boolean} next */
  function setPresentationMode(next) {
    clearTrace();
    presentationMode = next;
    document.body.classList.toggle('presentation-mode', presentationMode);
    presentToggle.setAttribute('aria-pressed', presentationMode ? 'true' : 'false');
    presentHud.hidden = !presentationMode;
    if (!presentationMode) {
      laserActive = false;
      laserToggleBtn.setAttribute('aria-pressed', 'false');
      laserDot.hidden = true;
      clearSpotlight();
    }
    if (view.mode === 'auto_fit') {
      setTimeout(() => fit(false), 30);
    }
  }

  function toggleLaser() {
    laserActive = !laserActive;
    laserToggleBtn.setAttribute('aria-pressed', laserActive ? 'true' : 'false');
    if (!laserActive) {
      laserDot.hidden = true;
    }
  }

  // ---- Step-by-Step Architecture Walkthrough Playback ----------------------------------

  function stopWalkthroughAutoPlay() {
    if (walkthroughTimer !== undefined) {
      clearInterval(walkthroughTimer);
      walkthroughTimer = undefined;
    }
    if (stepPlayBtn) {
      stepPlayBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function updateWalkthroughHud() {
    if (!walkthroughHud || !stepCaption) {
      return;
    }
    if (walkthroughSteps.length === 0 || uiPhase === 'error' || uiPhase === 'empty') {
      walkthroughHud.hidden = true;
      return;
    }
    walkthroughHud.hidden = false;
    if (walkthroughIdx < 0 || walkthroughIdx >= walkthroughSteps.length) {
      stepCaption.textContent = L.walkthroughHint.replace('{0}', String(walkthroughSteps.length));
    } else {
      const s = walkthroughSteps[walkthroughIdx];
      stepCaption.textContent = `${walkthroughIdx + 1}/${walkthroughSteps.length}: ${s.title}`;
    }
  }

  /**
   * @param {number} idx
   * @param {boolean} [center]
   */
  function applyWalkthroughStep(idx, center = true) {
    if (walkthroughSteps.length === 0) {
      return;
    }
    walkthroughIdx = ((idx % walkthroughSteps.length) + walkthroughSteps.length) % walkthroughSteps.length;
    updateWalkthroughHud();
    if (!currentSvg) {
      return;
    }
    clearSpotlight();
    clearTrace();
    const step = walkthroughSteps[walkthroughIdx];
    const needles = (step.targets || []).map((t) => t.toLowerCase()).filter((t) => t.length >= 1);
    if (needles.length === 0) {
      return;
    }
    const candidates = currentSvg.querySelectorAll(
      'g.node, g.cluster, g.edgePath, g.actor, g.classGroup, g.statediagram-state, g.er.entityBox, g.entity, g.elem, g[id^="elem_"], g[id^="flowchart-"], g.d2-node, g.d2-container',
    );
    /** @type {Element | null} */
    let firstMatched = null;
    for (const el of candidates) {
      const txt = (el.textContent || '').trim().toLowerCase();
      const idAttr = (el.getAttribute('id') || '').toLowerCase();
      const hit = needles.some((nd) => txt === nd || txt.includes(nd) || idAttr.includes(nd));
      if (hit) {
        el.classList.add('drawnext-spotlight-target');
        if (!firstMatched) {
          firstMatched = el;
        }
      }
    }
    if (firstMatched) {
      currentSvg.classList.add('drawnext-has-spotlight');
      if (center) {
        centerViewportOnElement(firstMatched);
      }
    }
  }

  function resetWalkthroughSpotlight() {
    stopWalkthroughAutoPlay();
    walkthroughIdx = -1;
    clearSpotlight();
    updateWalkthroughHud();
  }

  stepPrevBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    stopWalkthroughAutoPlay();
    applyWalkthroughStep(walkthroughIdx <= 0 ? walkthroughSteps.length - 1 : walkthroughIdx - 1);
  });
  stepNextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    stopWalkthroughAutoPlay();
    applyWalkthroughStep(walkthroughIdx < 0 ? 0 : walkthroughIdx + 1);
  });
  stepCloseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    resetWalkthroughSpotlight();
  });
  stepPlayBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (walkthroughTimer !== undefined) {
      stopWalkthroughAutoPlay();
      return;
    }
    if (walkthroughSteps.length === 0) {
      return;
    }
    applyWalkthroughStep(walkthroughIdx < 0 ? 0 : walkthroughIdx + 1);
    stepPlayBtn.setAttribute('aria-pressed', 'true');
    walkthroughTimer = setInterval(() => {
      if (walkthroughSteps.length === 0) {
        stopWalkthroughAutoPlay();
        return;
      }
      applyWalkthroughStep(walkthroughIdx + 1);
    }, 2400);
  });

  // Explicit single-flight coalescing state machine for Mermaid renders:
  // `idle` -> `rendering` <-> `rendering_dirty` -> `idle`
  let mermaidTheme = '';
  let renderCount = 0;
  /** @type {'idle' | 'rendering' | 'rendering_dirty'} */
  let mermaidPhase = 'idle';
  /** Showing an outdated result is only worth it when it does not delay the current one much. */
  const SHOW_SUPERSEDED_MS = 250;
  const SNAPSHOT_DELAY_MS = 300;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let snapshotTimer;
  /**
   * @typedef {{ source: string, theme: string, look: string, live: boolean, rev: number }} MermaidJob
   * @type {MermaidJob | null}
   */
  let nextMermaidJob = null;

  /** @param {MermaidJob} job */
  async function renderMermaid(job) {
    nextMermaidJob = job;
    if (mermaidPhase === 'rendering' || mermaidPhase === 'rendering_dirty') {
      mermaidPhase = 'rendering_dirty';
      return;
    }
    mermaidPhase = 'rendering';
    transitionUiPhase('loading');
    try {
      while (nextMermaidJob) {
        const next = nextMermaidJob;
        nextMermaidJob = null;
        mermaidPhase = 'rendering';
        await renderMermaidNow(next);
      }
    } finally {
      mermaidPhase = 'idle';
      if (uiPhase === 'loading') {
        clearTimeout(spinnerTimer);
        spinner.hidden = true;
      }
    }
  }

  /** Loads Mermaid on first use and applies theme and look. @param {string} theme @param {string} look */
  async function configuredMermaid(theme, look) {
    /** @type {any} */
    let mermaid;
    try {
      mermaid = await mermaidLoader.load();
    } catch {
      throw new Error(MSG_MERMAID_LOAD);
    }
    const renderKey = `${theme}:${look}`;
    if (renderKey !== mermaidTheme) {
      mermaid.initialize({
        startOnLoad: false,
        theme,
        look,
        securityLevel: 'strict',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      mermaidTheme = renderKey;
    }
    return mermaid;
  }

  /** @param {MermaidJob} job */
  async function renderMermaidNow({ source, theme, look, live, rev }) {
    clearTimeout(snapshotTimer);
    if (!source.trim()) {
      showEmpty();
      return;
    }
    document.body.dataset.theme = theme;
    const id = `drawnext-mermaid-${++renderCount}`;
    try {
      const mermaid = await configuredMermaid(theme, look);
      const startedAt = performance.now();
      const { svg } = await mermaid.render(id, source);
      if (mermaidPhase === 'rendering_dirty' && performance.now() - startedAt > SHOW_SUPERSEDED_MS) {
        return;
      }
      showSvg(svg, startedAt);
      snapshotTimer = setTimeout(() => vscode.postMessage({ type: 'snapshot', rev, svg }), SNAPSHOT_DELAY_MS);
    } catch (err) {
      if (mermaidPhase !== 'rendering_dirty') {
        showError(errorMessage(err), errorLine(err), live);
      }
    } finally {
      document.getElementById(`d${id}`)?.remove();
      const leftover = document.getElementById(id);
      if (leftover && !canvas.contains(leftover)) {
        leftover.remove();
      }
    }
  }

  function errorMessage(/** @type {any} */ err) {
    if (!err) {
      return 'Unknown error';
    }
    return String(err.message || err.str || err);
  }

  function errorLine(/** @type {any} */ err) {
    const locLine = err && err.hash && ((err.hash.loc && err.hash.loc.first_line) || err.hash.line);
    if (typeof locLine === 'number' && locLine >= 1) {
      return locLine;
    }
    const msg = errorMessage(err);
    const m = /(?:Parse error on line|line)\s+(\d+)/i.exec(msg);
    return m ? parseInt(m[1], 10) : undefined;
  }

  // ---- Export & Clipboard --------------------------------------------------------------

  function serializeSvg() {
    if (!currentSvg) {
      return null;
    }
    const clone = /** @type {SVGSVGElement} */ (currentSvg.cloneNode(true));
    clone.removeAttribute('style');
    for (const el of [clone, ...clone.querySelectorAll('[class*="drawnext-"]')]) {
      el.classList.remove(...RUNTIME_CLASSES);
      if (el.getAttribute('class') === '') {
        el.removeAttribute('class');
      }
    }
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(natural.width));
    clone.setAttribute('height', String(natural.height));
    return new XMLSerializer().serializeToString(clone);
  }

  /** @param {boolean} [forceWhiteBg] @returns {Promise<HTMLCanvasElement | null>} */
  function rasterizeToCanvas(forceWhiteBg = false) {
    const data = serializeSvg();
    if (!data) {
      return Promise.resolve(null);
    }
    const scale = pngScale;
    const transparent = forceWhiteBg ? false : pngTransparent || view.bg === 'grid';
    const url = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml' }));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = Math.ceil(natural.width * scale);
          c.height = Math.ceil(natural.height * scale);
          const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
          if (!transparent) {
            ctx.fillStyle = forceWhiteBg
              ? '#ffffff'
              : view.bg === 'dark'
                ? '#1e1e1e'
                : view.bg === 'light'
                  ? '#ffffff'
                  : getComputedStyle(stage).backgroundColor || '#ffffff';
            ctx.fillRect(0, 0, c.width, c.height);
          }
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c);
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(MSG_PNG_RASTER));
      };
      img.src = url;
    });
  }

  function exportSvg(silent = false) {
    const data = serializeSvg();
    if (data) {
      vscode.postMessage({ type: silent ? 'autoExportData' : 'export', format: 'svg', data });
    }
  }

  async function exportPng(silent = false) {
    try {
      const c = await rasterizeToCanvas();
      if (c) {
        vscode.postMessage({ type: silent ? 'autoExportData' : 'export', format: 'png', data: c.toDataURL('image/png') });
      }
    } catch (err) {
      if (!silent) {
        vscode.postMessage({ type: 'error', message: errorMessage(err) });
      }
    }
  }

  async function exportPdf(silent = false) {
    try {
      const c = await rasterizeToCanvas(true);
      if (c) {
        vscode.postMessage({
          type: silent ? 'autoExportData' : 'export',
          format: 'pdf',
          data: c.toDataURL('image/png'),
          width: natural.width,
          height: natural.height,
        });
      }
    } catch (err) {
      if (!silent) {
        vscode.postMessage({ type: 'error', message: errorMessage(err) });
      }
    }
  }

  /**
   * Renders an offscreen Mermaid diagram without modifying the visible preview canvas.
   * @param {number} requestId
   * @param {string} source
   * @param {string} theme
   * @param {'svg' | 'png'} format
   * @param {string} [look]
   */
  async function renderMermaidOffscreen(requestId, source, theme, format, look = 'classic') {
    try {
      const mermaid = await configuredMermaid(theme, look);
      const id = `drawnext-offscreen-${++renderCount}`;
      const { svg } = await mermaid.render(id, source);
      document.getElementById(`d${id}`)?.remove();
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const root = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (doc.documentElement));
      const vb = root.viewBox && root.viewBox.baseVal;
      const w = (vb && vb.width > 0 ? vb.width : parseFloat(root.getAttribute('width') || '400')) || 400;
      const h = (vb && vb.height > 0 ? vb.height : parseFloat(root.getAttribute('height') || '300')) || 300;
      root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      root.setAttribute('width', String(w));
      root.setAttribute('height', String(h));
      root.removeAttribute('style');
      const serialized = new XMLSerializer().serializeToString(root);
      if (format === 'svg') {
        vscode.postMessage({ type: 'offscreenRendered', requestId, data: serialized, width: w, height: h });
        return;
      }
      const url = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml' }));
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = Math.ceil(w * pngScale);
          c.height = Math.ceil(h * pngScale);
          const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          vscode.postMessage({ type: 'offscreenRendered', requestId, data: c.toDataURL('image/png'), width: w, height: h });
        } catch (e) {
          vscode.postMessage({ type: 'offscreenRendered', requestId, error: errorMessage(e) });
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        vscode.postMessage({ type: 'offscreenRendered', requestId, error: MSG_PNG_RASTER });
      };
      img.src = url;
    } catch (err) {
      vscode.postMessage({ type: 'offscreenRendered', requestId, error: errorMessage(err) });
    }
  }

  async function copyPng() {
    try {
      const c = await rasterizeToCanvas();
      if (!c) {
        return;
      }
      const blob = await new Promise((resolve, reject) => {
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG.'))), 'image/png');
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      vscode.postMessage({ type: 'copiedPng' });
    } catch (err) {
      vscode.postMessage({ type: 'error', message: `Copy PNG failed: ${errorMessage(err)}` });
    }
  }

  // ---- UI events -----------------------------------------------------------------------

  function fitWindow() {
    view.mode = 'auto_fit';
    fit(true);
  }

  /** @param {string} mode */
  function setBackground(mode) {
    view.bg = BG_MODES.includes(mode) ? mode : 'auto';
    syncBgUi();
    persistNow();
  }

  function toggleMinimap() {
    view.showMap = !view.showMap;
    syncMapUi();
    persistNow();
  }

  arrowNav($('toolbar'), 'button:not([role^="menuitem"])');

  $('zoomIn').addEventListener('click', () => zoomTo(view.zoom * 1.25));
  $('zoomOut').addEventListener('click', () => zoomTo(view.zoom / 1.25));
  $('fit').addEventListener('click', () => fitWindow());
  $('zoomFit').addEventListener('click', () => fitWindow());
  $('zoomFitWidth').addEventListener('click', () => fitWidth());
  dropdown(zoomLabel, $('zoomDropdown'));
  $('zoomDropdown').addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest('[data-zoom]') : null;
    if (item) {
      zoomTo(Number(item.getAttribute('data-zoom')) / 100);
    }
  });
  dropdown(bgToggle, $('bgDropdown'));
  $('bgDropdown').addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest('[data-bg-mode]') : null;
    if (item) {
      setBackground(item.getAttribute('data-bg-mode') || 'auto');
    }
  });
  lockToggle.addEventListener('click', () => {
    vscode.postMessage({ type: 'toggleLock' });
  });
  findToggle.addEventListener('click', () => {
    if (findBar.hidden) {
      openFindBar();
    } else {
      closeFindBar();
    }
  });
  presentToggle.addEventListener('click', () => setPresentationMode(!presentationMode));
  laserToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleLaser();
  });
  exitPresentBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setPresentationMode(false);
  });
  mapToggle.addEventListener('click', toggleMinimap);
  settingsToggle.addEventListener('click', () => {
    settingsDrawer?.toggle();
  });
  findInput.addEventListener('input', () => runSearch(findInput.value, true));
  findInput.addEventListener('keydown', (e) => {
    if (e.isComposing) {
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      stepSearchMatch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFindBar();
    }
  });
  $('findPrev').addEventListener('click', () => stepSearchMatch(-1));
  $('findNext').addEventListener('click', () => stepSearchMatch(1));
  $('findClose').addEventListener('click', () => closeFindBar());

  // Minimap click & drag navigation
  let minimapDragging = false;
  /** @param {PointerEvent} e */
  function panFromMinimapEvent(e) {
    if (!natural.width || !natural.height || !view.zoom) {
      return;
    }
    const rect = minimap.getBoundingClientRect();
    const { scale, ox, oy } = minimapGeometry();
    const nx = (e.clientX - rect.left - minimap.clientLeft - ox) / scale;
    const ny = (e.clientY - rect.top - minimap.clientTop - oy) / scale;
    view.x = stage.clientWidth / 2 - nx * view.zoom;
    view.y = stage.clientHeight / 2 - ny * view.zoom;
    view.mode = 'manual';
    applyView(false);
  }
  minimap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) {
      return;
    }
    e.stopPropagation();
    minimapDragging = true;
    minimap.setPointerCapture(e.pointerId);
    panFromMinimapEvent(e);
  });
  minimap.addEventListener('pointermove', (e) => {
    if (minimapDragging) {
      e.stopPropagation();
      panFromMinimapEvent(e);
    }
  });
  const endMinimapDrag = () => {
    if (minimapDragging) {
      minimapDragging = false;
      persistNow();
    }
  };
  minimap.addEventListener('pointerup', endMinimapDrag);
  minimap.addEventListener('pointercancel', endMinimapDrag);

  dropdown(exportMenuBtn, exportDropdown);

  prevItem.addEventListener('click', () => vscode.postMessage({ type: 'navigate', delta: -1 }));
  nextItem.addEventListener('click', () => vscode.postMessage({ type: 'navigate', delta: 1 }));
  $('exportSvg').addEventListener('click', () => {
    exportSvg(false);
  });
  $('exportPng').addEventListener('click', () => {
    void exportPng(false);
  });
  $('exportPdf').addEventListener('click', () => {
    void exportPdf(false);
  });
  $('exportHtml')?.addEventListener('click', () => {
    const data = serializeSvg();
    if (data) {
      vscode.postMessage({ type: 'export', format: 'html', data });
    }
  });
  $('copySvg').addEventListener('click', () => {
    const data = serializeSvg();
    if (data) {
      vscode.postMessage({ type: 'copy', data });
    }
  });
  $('copyPng').addEventListener('click', () => {
    void copyPng();
  });
  aiStudioBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'openAiStudio' });
  });
  aiFixBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'aiFixSyntax', errorHint: errorBox.textContent || '' });
  });

  // ---- Command palette -----------------------------------------------------------------

  /** Menu entries and toolbar buttons double as palette commands, so both always stay in step. */
  function paletteItems() {
    const iconOf = (/** @type {Element | null} */ el) => el?.querySelector('.dg-icon') ?? null;
    const click = (/** @type {string} */ id) => () => $(id).click();
    /** @param {string} group @param {string} id @param {string} label @param {string[]} [keys] */
    const button = (group, id, label, keys) => ({ group, label, keys, iconFrom: iconOf($(id)), run: click(id) });
    const items = [];
    if (currentSvg) {
      items.push(
        button(L.groupView, 'zoomFit', L.fitTitle, ['F']),
        button(L.groupView, 'zoomFitWidth', L.fitWidth, ['W']),
        button(L.groupView, 'zoomIn', L.zoomIn, ['+']),
        button(L.groupView, 'zoomOut', L.zoomOut, ['-']),
        { group: L.groupView, label: L.resetZoom, keys: ['0'], iconFrom: iconOf($('findToggle')), run: () => zoomTo(1) },
        { ...button(L.groupView, 'mapToggle', L.mapTitle.replace(/\s*\(m\)$/i, ''), ['M']), checked: view.showMap },
        button(L.groupView, 'presentToggle', L.presentTitle.replace(/\s*\(p\)$/i, ''), ['P']),
      );
    }
    for (const [mode, label] of [['auto', L.bgOptAuto], ['light', L.bgOptLight], ['dark', L.bgOptDark], ['grid', L.bgOptGrid]]) {
      items.push({
        group: L.groupView,
        label: `${L.bgTitle}: ${label}`,
        iconFrom: iconOf(bgToggle),
        checked: view.bg === mode,
        run: () => setBackground(mode),
      });
    }
    if (currentSvg) {
      items.push({ ...button(L.groupTools, 'findToggle', L.findPlaceholder.replace(/…$/, ''), ['/']), run: openFindBar });
    }
    if (!prevItem.hidden) {
      items.push(
        button(L.groupTools, 'prevItem', L.prevTitle.replace(/\s*\(\[\)$/, ''), ['[']),
        button(L.groupTools, 'nextItem', L.nextTitle.replace(/\s*\(\]\)$/, ''), [']']),
      );
    }
    items.push({ ...button(L.groupTools, 'lockToggle', L.lockTitle), checked: locked });
    if (aiStudioBtn) {
      items.push(button(L.groupTools, 'aiStudioBtn', L.aiTitle));
    }
    if (aiFixBtn && !aiFixBtn.hidden) {
      items.push(button(L.groupTools, 'aiFixBtn', L.fixWithAi));
    }
    items.push(button(L.groupTools, 'settingsToggle', L.settingsTitle));
    if (currentSvg) {
      for (const id of ['exportSvg', 'exportPng', 'exportPdf', 'exportHtml', 'copySvg', 'copyPng']) {
        items.push(button(L.exportMenu, id, $(id).querySelector('.btn-label')?.textContent || ''));
      }
      const nodeIcon = iconOf(emptyBox);
      for (const node of getGraph()?.nodes.values() ?? []) {
        if (node.label) {
          items.push({
            group: L.groupNodes,
            label: node.label,
            keywords: node.key,
            iconFrom: nodeIcon,
            run: () => {
              if (!presentationMode) applyTrace(node.key);
              centerViewportOnElement(node.el);
            },
          });
        }
      }
    }
    return items;
  }

  const palette = commandPalette({
    getItems: paletteItems,
    getText: () => ({ title: L.paletteTitle, placeholder: L.palettePlaceholder, empty: L.paletteEmpty }),
    maxPerGroup: 200,
  });
  paletteBtn.addEventListener('click', () => palette.open());

  let pointerMovedDuringDrag = false;
  stage.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target || pointerMovedDuringDrag || target.closest(HUD_SELECTOR)) {
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const anchor = target.closest('a');
      const href = anchor && (anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || '').trim();
      const textEl = target.closest('text, foreignObject');
      const label = (href || (textEl && textEl.textContent) || '').trim();
      if (label) {
        e.preventDefault();
        vscode.postMessage({ type: 'codeLink', target: label, fallbackLabel: label });
      }
      return;
    }
    if (!presentationMode && currentSvg) {
      const key = nodeKeyAt(target);
      if (key) {
        applyTrace(key);
      } else {
        clearTrace();
      }
      return;
    }
    if (presentationMode && currentSvg) {
      const spotCandidate = target.closest(
        'g.node, g.cluster, g.edgePath, g.actor, g.classGroup, g.statediagram-state, g.er.entityBox, g.entity, g.elem, g[id^="elem_"], g[id^="flowchart-"], g[class*="node"]',
      );
      if (spotCandidate && currentSvg.contains(spotCandidate)) {
        const already = spotCandidate.classList.contains('drawnext-spotlight-target');
        clearSpotlight();
        if (!already) {
          currentSvg.classList.add('drawnext-has-spotlight');
          spotCandidate.classList.add('drawnext-spotlight-target');
        }
      } else {
        clearSpotlight();
      }
    }
  });

  stage.addEventListener('dblclick', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (target && target.closest(HUD_SELECTOR)) {
      return;
    }
    let label = '';
    const textEl = target && target.closest('text, foreignObject');
    if (textEl) {
      label = (textEl.textContent || '').trim();
    }
    if (/^#[A-Za-z_$]/.test(label) || /^[A-Za-z0-9_./-]+\.[A-Za-z]{1,8}(?::\d+|#L\d+)?$/.test(label)) {
      vscode.postMessage({ type: 'codeLink', target: label, fallbackLabel: label });
      return;
    }
    vscode.postMessage({ type: 'openSource', label });
  });

  stage.addEventListener(
    'wheel',
    (e) => {
      const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
      e.preventDefault();
      if (target && target.closest('.dg-float')) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomTo(view.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top, false);
      } else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        view.mode = 'manual';
        applyView(false);
      }
    },
    { passive: false },
  );

  /**
   * Explicit pointer gesture state: `idle` -> `pressed` -> `panning`. The pointer is captured
   * only once a press turns into a pan: capturing on press would retarget the following
   * click / dblclick from the diagram node to the stage.
   * @type {{ phase: 'idle' } | { phase: 'pressed' | 'panning', startX: number, startY: number, anchorX: number, anchorY: number }}
   */
  let pointerGesture = { phase: 'idle' };

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) {
      return;
    }
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    pointerMovedDuringDrag = false;
    if (target && target.closest(HUD_SELECTOR)) {
      return;
    }
    if ((e.ctrlKey || e.metaKey) && target && target.closest('text, foreignObject, a')) {
      return;
    }
    pointerGesture = {
      phase: 'pressed',
      startX: e.clientX,
      startY: e.clientY,
      anchorX: e.clientX - view.x,
      anchorY: e.clientY - view.y,
    };
  });
  stage.addEventListener('pointermove', (e) => {
    if (laserActive || (presentationMode && e.shiftKey)) {
      const rect = stage.getBoundingClientRect();
      laserDot.hidden = false;
      laserDot.style.left = `${e.clientX - rect.left}px`;
      laserDot.style.top = `${e.clientY - rect.top}px`;
    } else if (!laserActive && !laserDot.hidden) {
      laserDot.hidden = true;
    }
    if (pointerGesture.phase === 'pressed') {
      if (e.buttons === 0) {
        // Released outside the webview before the press became a pan.
        pointerGesture = { phase: 'idle' };
        return;
      }
      if (Math.hypot(e.clientX - pointerGesture.startX, e.clientY - pointerGesture.startY) <= 4) {
        return;
      }
      pointerGesture = { ...pointerGesture, phase: 'panning' };
      pointerMovedDuringDrag = true;
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('dragging');
    }
    if (pointerGesture.phase !== 'panning') {
      return;
    }
    view.x = e.clientX - pointerGesture.anchorX;
    view.y = e.clientY - pointerGesture.anchorY;
    view.mode = 'manual';
    applyView(false);
  });
  stage.addEventListener('pointerleave', () => {
    laserDot.hidden = true;
  });
  const endDrag = () => {
    if (pointerGesture.phase === 'panning') {
      stage.classList.remove('dragging');
      persistNow();
    }
    pointerGesture = { phase: 'idle' };
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  window.addEventListener('keydown', (e) => {
    // Menus, the palette and the drawer consume their own keys; shortcuts stay off behind the drawer.
    if (e.defaultPrevented || e.isComposing || settingsDrawer?.isOpen()) {
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openFindBar();
      return;
    }
    if (e.key === 'Escape' && !findBar.hidden) {
      e.preventDefault();
      closeFindBar();
      return;
    }
    if (e.key === 'Escape' && tracedKey) {
      e.preventDefault();
      clearTrace();
      return;
    }
    if (e.key === 'Escape' && walkthroughIdx >= 0) {
      e.preventDefault();
      resetWalkthroughSpotlight();
      return;
    }
    if (e.key === 'Escape' && presentationMode) {
      e.preventDefault();
      if (!clearSpotlight()) {
        setPresentationMode(false);
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (e.key === 'ArrowRight' && walkthroughSteps.length > 0) {
      e.preventDefault();
      stopWalkthroughAutoPlay();
      applyWalkthroughStep(walkthroughIdx < 0 ? 0 : walkthroughIdx + 1);
      return;
    }
    if (e.key === 'ArrowLeft' && walkthroughSteps.length > 0) {
      e.preventDefault();
      stopWalkthroughAutoPlay();
      applyWalkthroughStep(walkthroughIdx <= 0 ? walkthroughSteps.length - 1 : walkthroughIdx - 1);
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      palette.open();
    } else if (e.key === '/') {
      e.preventDefault();
      openFindBar();
    } else if (e.key === 'p') {
      setPresentationMode(!presentationMode);
    } else if (e.key === 'l' && presentationMode) {
      toggleLaser();
    } else if (e.key === 'm') {
      toggleMinimap();
    } else if (e.key === '+' || e.key === '=') {
      zoomTo(view.zoom * 1.25);
    } else if (e.key === '-') {
      zoomTo(view.zoom / 1.25);
    } else if (e.key === '0') {
      zoomTo(1);
    } else if (e.key === 'f') {
      fitWindow();
    } else if (e.key === 'w') {
      fitWidth();
    } else if (e.key === '[') {
      vscode.postMessage({ type: 'navigate', delta: -1 });
    } else if (e.key === ']') {
      vscode.postMessage({ type: 'navigate', delta: 1 });
    }
  });

  window.addEventListener('resize', () => {
    if (view.mode === 'auto_fit') {
      fit(false);
    } else {
      updateMinimapViewport();
    }
  });
  window.addEventListener('pagehide', persistNow);

  // ---- Localization --------------------------------------------------------------------

  /** Re-applies every localized label after a live language switch. */
  function applyLabels() {
    /** @type {Array<[string, string | undefined, string | undefined]>} id, text, tooltip */
    const table = [
      ['zoomOut', undefined, L.zoomOut],
      ['zoomLabel', undefined, L.zoomLevel],
      ['zoomIn', undefined, L.zoomIn],
      ['zoomFit', L.fitTitle, undefined],
      ['zoomFitWidth', L.fitWidth, undefined],
      ['fit', L.fit, L.fitTitle],
      ['bgToggle', undefined, L.bgTitle],
      ['mapToggle', L.map, L.mapTitle],
      ['findToggle', L.find, L.findTitle],
      ['presentToggle', L.present, L.presentTitle],
      ['exitPresentBtn', L.exitPresent, undefined],
      ['laserToggleBtn', L.laser, undefined],
      ['lockToggle', undefined, L.lockTitle],
      ['exportMenuBtn', L.exportMenu, L.exportMenuTitle],
      ['exportSvg', L.exportSvg, L.exportSvgTitle],
      ['exportPng', L.exportPng, L.exportPngTitle],
      ['exportPdf', L.exportPdf, L.exportPdfTitle],
      ['exportHtml', L.exportHtml, L.exportHtmlTitle],
      ['copySvg', L.copySvg, L.copySvgTitle],
      ['copyPng', L.copyPng, L.copyPngTitle],
      ['prevItem', undefined, L.prevTitle],
      ['nextItem', undefined, L.nextTitle],
      ['spinner', L.rendering, undefined],
      ['paletteBtn', undefined, L.paletteTitle],
      ['aiStudioBtn', undefined, L.aiTitle],
      ['aiFixBtn', L.fixWithAi, undefined],
      ['settingsToggle', undefined, L.settingsTitle],
      ['findPrev', undefined, L.findPrev],
      ['findNext', undefined, L.findNext],
      ['findClose', undefined, L.findClose],
      ['empty', L.empty, undefined],
      ['traceSource', undefined, L.traceSource],
      ['traceClear', undefined, L.traceClear],
      ['traceDeep', L.traceDeep, L.traceDeepTitle],
    ];
    for (const [id, text, title] of table) {
      setLabel($(id), text);
      setTitle($(id), title);
    }
    findInput.placeholder = L.findPlaceholder;
    findInput.setAttribute('aria-label', L.findPlaceholder);
    const options = { auto: L.bgOptAuto, light: L.bgOptLight, dark: L.bgOptDark, grid: L.bgOptGrid };
    for (const [mode, text] of Object.entries(options)) {
      setLabel($('bgDropdown').querySelector(`[data-bg-mode="${mode}"]`), text);
    }
    const directions = { both: L.traceBoth, up: L.traceUp, down: L.traceDown };
    for (const [direction, text] of Object.entries(directions)) {
      setLabel(traceDirection.querySelector(`[data-direction="${direction}"]`), text);
    }
    updateWalkthroughHud();
    syncBgUi();
    syncLockUi();
    if (tracedKey) {
      applyTrace(tracedKey);
    }
  }

  // ---- Host messages -------------------------------------------------------------------

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') {
      return;
    }
    switch (msg.type) {
      case 'mermaid': {
        info.textContent = '';
        prevItem.hidden = true;
        nextItem.hidden = true;
        const theme = String(msg.theme || 'default');
        if (typeof msg.svg === 'string' && !currentSvg && mermaidPhase === 'idle') {
          // The page was reloaded after being hidden: show the kept result, then get ready for edits.
          document.body.dataset.theme = theme;
          renderCount = Math.max(renderCount, Number(/id="drawnext-mermaid-(\d+)"/.exec(msg.svg)?.[1]) || 0);
          showSvg(msg.svg);
          requestIdleCallback(() => mermaidLoader.load().catch(() => undefined));
          break;
        }
        void renderMermaid({
          source: String(msg.source ?? ''),
          theme,
          look: msg.look === 'handDrawn' ? 'handDrawn' : 'classic',
          live: msg.live === true,
          rev: Number(msg.rev),
        });
        break;
      }
      case 'walkthrough':
        walkthroughSteps = Array.isArray(msg.steps) ? msg.steps : [];
        if (walkthroughSteps.length === 0) {
          stopWalkthroughAutoPlay();
          walkthroughIdx = -1;
        } else if (walkthroughIdx >= walkthroughSteps.length) {
          walkthroughIdx = walkthroughSteps.length - 1;
        }
        updateWalkthroughHud();
        break;
      case 'svg':
        info.textContent = msg.info || '';
        prevItem.hidden = !msg.canNav;
        nextItem.hidden = !msg.canNav;
        showSvg(String(msg.svg));
        break;
      case 'config':
        if (typeof msg.pngScale === 'number' && msg.pngScale >= 1) {
          pngScale = msg.pngScale;
        }
        if (typeof msg.pngTransparent === 'boolean') {
          pngTransparent = msg.pngTransparent;
        }
        if (typeof msg.locked === 'boolean') {
          locked = msg.locked;
          syncLockUi();
          persistNow();
        }
        if (typeof msg.uri === 'string') {
          ds.uri = msg.uri;
          persistNow();
        }
        if (msg.labels && typeof msg.labels === 'object') {
          L = msg.labels;
          applyLabels();
        }
        if (msg.settings) {
          settingsDrawer?.setState(msg.settings);
        }
        break;
      case 'settingsState':
        settingsDrawer?.setState(msg.settings);
        break;
      case 'toggleSettings':
        if (msg.settings) {
          settingsDrawer?.setState(msg.settings);
        }
        if (msg.open === true) {
          settingsDrawer?.open();
        } else if (msg.open === false) {
          settingsDrawer?.close();
        } else {
          settingsDrawer?.toggle();
        }
        break;
      case 'highlightCode': {
        if (!currentSvg || !Array.isArray(msg.candidates)) {
          break;
        }
        currentSvg.querySelectorAll('.drawnext-code-sync').forEach((el) => el.classList.remove('drawnext-code-sync'));
        const needles = msg.candidates.map((s) => String(s || '').trim().toLowerCase()).filter((s) => s.length >= 2);
        if (needles.length === 0) {
          break;
        }
        const candidatesEls = currentSvg.querySelectorAll('g.node, g.classGroup, g.statediagram-state, g.entity, g.elem, g[id^="elem_"], g.actor, a');
        let firstHit = null;
        for (const el of candidatesEls) {
          const txt = (el.textContent || '').trim().toLowerCase();
          const href = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').trim().toLowerCase();
          const matched = needles.some((nd) => {
            const bare = nd.startsWith('#') ? nd.slice(1) : nd;
            return (
              (href && (href.includes(nd) || href.includes(bare))) ||
              txt === bare ||
              txt.includes(nd) ||
              new RegExp(`\\b${bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(txt)
            );
          });
          if (matched) {
            el.classList.add('drawnext-code-sync');
            if (!firstHit) firstHit = el;
          }
        }
        if (firstHit && pointerGesture.phase === 'idle') {
          // Client rects include the node's own transform, which getBBox() ignores.
          const hit = firstHit.getBoundingClientRect();
          const area = stage.getBoundingClientRect();
          const cx = hit.left + hit.width / 2 - area.left;
          const cy = hit.top + hit.height / 2 - area.top;
          if (cx < 40 || cy < 40 || cx > area.width - 40 || cy > area.height - 40) {
            centerViewportOnElement(firstHit);
          }
        }
        break;
      }
      case 'silentExport':
        if (msg.format === 'svg') {
          exportSvg(true);
        } else if (msg.format === 'png') {
          void exportPng(true);
        } else if (msg.format === 'pdf') {
          void exportPdf(true);
        }
        break;
      case 'renderOffscreen':
        void renderMermaidOffscreen(
          Number(msg.requestId),
          String(msg.source ?? ''),
          String(msg.theme || 'default'),
          msg.format === 'png' ? 'png' : 'svg',
          msg.look === 'handDrawn' ? 'handDrawn' : 'classic',
        );
        break;
      case 'loading':
        transitionUiPhase('loading');
        break;
      case 'empty':
        info.textContent = '';
        prevItem.hidden = true;
        nextItem.hidden = true;
        showEmpty();
        break;
      case 'error':
        showError(String(msg.message), undefined, msg.live === true);
        break;
    }
  });

  transitionUiPhase('booting');
  syncBgUi();
  syncLockUi();
  syncMapUi();
  renderTransform();
  persistNow();
  vscode.postMessage({ type: 'ready' });
})();
