// @ts-check
// Interactive Git Visual Diagram Diff webview supporting Side-by-Side synchronized pan/zoom,
// cursor-anchored wheel zoom, Swipe curtain with keyboard control, Onion-Skin + Pixel Diff,
// Git baseline ref selection, Multi-Page diagram switching, and a list of changed nodes and edges.
(function () {
  // @ts-ignore injected by VS Code
  const vscode = acquireVsCodeApi();
  // @ts-ignore injected by media/shared/mermaidLoader.js (only for Mermaid files)
  const mermaidLoader = window.DrawNextMermaid;
  // @ts-ignore injected by media/preview/graph.js
  const graphLib = window.DrawNextGraph;

  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  /**
   * Set a button's text while keeping its icon (text lives in `.btn-label`).
   * @param {Element | null | undefined} el
   * @param {string | undefined} text
   */
  const setLabel = (el, text) => {
    if (!el || typeof text !== 'string') return;
    const target = el.querySelector('.btn-label');
    if (target) target.textContent = text;
    else el.textContent = text;
  };
  // @ts-ignore injected by media/shared/ui.js
  const { arrowNav } = window.DrawNextUi;
  const diffStage = $('diffStage');
  const sideView = $('sideView');
  const overlayView = $('overlayView');
  const canvasBefore = $('canvasBefore');
  const canvasAfter = $('canvasAfter');
  const badgeBefore = $('badgeBefore');
  const badgeAfter = $('badgeAfter');
  const overlayBefore = $('overlayBefore');
  const overlayAfter = $('overlayAfter');
  const swipeDivider = $('swipeDivider');
  const onionControls = $('onionControls');
  const onionSlider = /** @type {HTMLInputElement} */ ($('onionSlider'));
  const pixelDiffBtn = $('pixelDiffBtn');
  const pixelDiffCanvas = /** @type {HTMLCanvasElement} */ ($('pixelDiffCanvas'));
  const diffStats = $('diffStats');
  const zoomResetBtn = $('zoomResetBtn');
  const gitRefBtn = $('gitRefBtn');
  const fileQueueWrap = $('fileQueueWrap');
  const fileQueueSelect = /** @type {HTMLSelectElement} */ ($('fileQueueSelect'));
  const pageSelect = /** @type {HTMLSelectElement} */ ($('pageSelect'));
  const changesBtn = $('changesBtn');
  const changesCount = $('changesCount');
  const changesPanel = $('changesPanel');
  const changesList = $('changesList');

  /** @type {'side' | 'swipe' | 'onion'} */
  let mode = 'side';
  /** @type {'auto_fit' | 'manual'} */
  let viewportMode = 'auto_fit';
  let zoom = 1;
  let panX = 24;
  let panY = 36;
  let swipePct = 50;
  let pixelDiffActive = false;
  let natural = { width: 480, height: 320 };
  let emptyLabel = 'Empty';
  let loadEpoch = 0;

  /** @type {{ svgOrDataUri: string, isPng: boolean } | null} */
  let renderedBefore = null;
  /** @type {{ svgOrDataUri: string, isPng: boolean } | null} */
  let renderedAfter = null;

  function applyTransforms() {
    const tf = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    canvasBefore.style.transform = tf;
    canvasAfter.style.transform = tf;
    overlayBefore.style.transform = tf;
    overlayAfter.style.transform = tf;
    pixelDiffCanvas.style.transform = tf;
    zoomResetBtn.textContent = `${Math.round(zoom * 100)}%`;
    updateOverlayClipAndOpacity();
  }

  /**
   * Zooms anchored at `(cx, cy)` relative to the active pane so the point under the cursor stays stationary.
   * @param {number} nextZoom
   * @param {number} [cx]
   * @param {number} [cy]
   */
  function zoomTo(nextZoom, cx, cy) {
    const clamped = Math.max(0.08, Math.min(12, nextZoom));
    const refEl = mode === 'side' ? $('paneAfter') : overlayView;
    const ax = cx !== undefined ? cx : (refEl.clientWidth || diffStage.clientWidth / 2) / 2;
    const ay = cy !== undefined ? cy : (refEl.clientHeight || diffStage.clientHeight) / 2;
    panX = ax - ((ax - panX) * clamped) / zoom;
    panY = ay - ((ay - panY) * clamped) / zoom;
    zoom = clamped;
    viewportMode = 'manual';
    applyTransforms();
  }

  function updateOverlayClipAndOpacity() {
    if (mode === 'swipe') {
      swipeDivider.hidden = false;
      swipeDivider.style.left = `${swipePct}%`;
      swipeDivider.setAttribute('aria-valuenow', String(Math.round(swipePct)));
      // The layers are panned and zoomed, so the divider is converted into their own coordinates.
      const x = ((overlayView.clientWidth * swipePct) / 100 - panX) / zoom;
      overlayBefore.style.clipPath = `inset(-100vmax calc(100% - ${x}px) -100vmax -100vmax)`;
      overlayAfter.style.clipPath = `inset(-100vmax -100vmax -100vmax ${x}px)`;
      overlayAfter.style.opacity = '1';
      overlayBefore.style.opacity = '1';
      pixelDiffCanvas.hidden = true;
    } else if (mode === 'onion') {
      swipeDivider.hidden = true;
      overlayBefore.style.clipPath = 'none';
      overlayAfter.style.clipPath = 'none';
      if (pixelDiffActive) {
        overlayBefore.style.opacity = '0.22';
        overlayAfter.style.opacity = '0.22';
        pixelDiffCanvas.hidden = false;
      } else {
        overlayBefore.style.opacity = '1';
        overlayAfter.style.opacity = String(Number(onionSlider.value) / 100);
        pixelDiffCanvas.hidden = true;
      }
    }
  }

  function fitToStage() {
    viewportMode = 'auto_fit';
    const pane = mode === 'side' ? $('paneAfter') : overlayView;
    const pw = Math.max(80, (pane.clientWidth || diffStage.clientWidth / 2) - 48);
    const ph = Math.max(80, (pane.clientHeight || diffStage.clientHeight) - 64);
    zoom = Math.min(1.5, Math.max(0.1, Math.min(pw / Math.max(1, natural.width), ph / Math.max(1, natural.height))));
    panX = Math.max(16, ((pane.clientWidth || pw) - natural.width * zoom) / 2);
    panY = Math.max(34, ((pane.clientHeight || ph) - natural.height * zoom) / 2);
    applyTransforms();
  }

  const modeNav = arrowNav(/** @type {HTMLElement} */ (document.querySelector('.diffModes')), '[role="tab"]', {
    selectedAttr: 'aria-selected',
    activate: true,
  });

  /** @param {'side' | 'swipe' | 'onion'} next */
  function setMode(next) {
    mode = next;
    diffStage.dataset.mode = next;
    document.querySelectorAll('.diffModes button').forEach((b) => {
      const btn = /** @type {HTMLButtonElement} */ (b);
      btn.classList.toggle('active', btn.dataset.mode === next);
      btn.setAttribute('aria-selected', btn.dataset.mode === next ? 'true' : 'false');
    });
    modeNav.sync();
    // Stays laid out: the overlay shares its arrow heads, and some relations are found by position.
    sideView.classList.toggle('concealed', next !== 'side');
    sideView.setAttribute('aria-hidden', String(next !== 'side'));
    overlayView.hidden = next === 'side';
    onionControls.hidden = next !== 'onion';
    fitToStage();
    if (next === 'onion' && pixelDiffActive) {
      void computePixelDiff();
    }
  }

  /** @param {string} markup */
  function parseCleanSvg(markup) {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
      return null;
    }
    svg.querySelectorAll('script, iframe, object, embed').forEach((n) => n.remove());
    for (const el of [svg, ...svg.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      }
    }
    const vb = /** @type {any} */ (svg).viewBox && /** @type {any} */ (svg).viewBox.baseVal;
    const w = (vb && vb.width > 0 ? vb.width : parseFloat(svg.getAttribute('width') || '480')) || 480;
    const h = (vb && vb.height > 0 ? vb.height : parseFloat(svg.getAttribute('height') || '320')) || 320;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.style.width = `${w}px`;
    svg.style.height = `${h}px`;
    svg.style.maxWidth = 'none';
    return { node: document.importNode(svg, true), serialized: new XMLSerializer().serializeToString(svg), width: w, height: h };
  }

  /** @param {string} theme @param {string} [look] */
  async function loadMermaid(theme, look) {
    const mermaid = await mermaidLoader.load();
    mermaid.initialize({
      startOnLoad: false,
      theme: theme || 'default',
      look: look === 'handDrawn' ? 'handDrawn' : 'classic',
      securityLevel: 'strict',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    });
    return mermaid;
  }

  let mmdSeq = 0;
  /**
   * @param {any} side
   * @param {Promise<any> | undefined} mermaidReady
   */
  async function resolveSideVisual(side, mermaidReady) {
    if (!side || side.empty) {
      return null;
    }
    if (side.renderKind === 'png') {
      return { svgOrDataUri: String(side.payload), isPng: true, width: 480, height: 320 };
    }
    let svgText = String(side.payload || '');
    if (side.renderKind === 'mermaid') {
      // Same id scheme as the preview: graph.js strips it so both versions stay comparable.
      const id = `drawnext-mermaid-${++mmdSeq}`;
      try {
        const mermaid = await mermaidReady;
        svgText = (await mermaid.render(id, svgText)).svg;
      } catch (err) {
        return { error: String((err && /** @type {any} */ (err).message) || err) };
      } finally {
        document.getElementById(`d${id}`)?.remove();
      }
    }
    const parsed = parseCleanSvg(svgText);
    if (!parsed) {
      return null;
    }
    return { svgOrDataUri: parsed.serialized, isPng: false, width: parsed.width, height: parsed.height, node: parsed.node };
  }

  /**
   * @param {HTMLElement} target
   * @param {any} resolved
   */
  function mountVisual(target, resolved) {
    target.replaceChildren();
    if (!resolved || resolved.error) {
      const empty = document.createElement('div');
      empty.className = 'emptyPlaceholder';
      empty.textContent = resolved?.error || emptyLabel;
      target.appendChild(empty);
      return;
    }
    if (resolved.isPng) {
      const img = document.createElement('img');
      img.src = resolved.svgOrDataUri;
      img.onload = () => {
        natural.width = Math.max(natural.width, img.naturalWidth || 400);
        natural.height = Math.max(natural.height, img.naturalHeight || 300);
        fitToStage();
      };
      target.appendChild(img);
      return;
    }
    if (resolved.node) {
      target.appendChild(resolved.node.cloneNode(true));
      return;
    }
    const parsed = parseCleanSvg(resolved.svgOrDataUri);
    if (parsed) {
      target.appendChild(parsed.node);
    }
  }

  /** @param {{ svgOrDataUri: string, isPng: boolean } | null} item @param {number} w @param {number} h */
  function rasterizeItem(item, w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    if (!item) {
      return Promise.resolve(ctx.getImageData(0, 0, w, h));
    }
    const url = item.isPng
      ? item.svgOrDataUri
      : URL.createObjectURL(new Blob([item.svgOrDataUri], { type: 'image/svg+xml' }));
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, img.naturalWidth || w, img.naturalHeight || h);
        if (!item.isPng) {
          URL.revokeObjectURL(url);
        }
        resolve(ctx.getImageData(0, 0, w, h));
      };
      img.onerror = () => {
        if (!item.isPng) {
          URL.revokeObjectURL(url);
        }
        resolve(ctx.getImageData(0, 0, w, h));
      };
      img.src = url;
    });
  }

  async function computePixelDiff() {
    const w = Math.max(1, Math.min(2400, Math.ceil(natural.width)));
    const h = Math.max(1, Math.min(2400, Math.ceil(natural.height)));
    const [imgA, imgB] = await Promise.all([rasterizeItem(renderedBefore, w, h), rasterizeItem(renderedAfter, w, h)]);
    pixelDiffCanvas.width = w;
    pixelDiffCanvas.height = h;
    pixelDiffCanvas.style.width = `${w}px`;
    pixelDiffCanvas.style.height = `${h}px`;
    const ctx = /** @type {CanvasRenderingContext2D} */ (pixelDiffCanvas.getContext('2d'));
    const out = ctx.createImageData(w, h);
    let changed = 0;
    const a = imgA.data;
    const b = imgB.data;
    const d = out.data;
    for (let i = 0; i < a.length; i += 4) {
      const delta = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]);
      if (delta > 28) {
        changed++;
        d[i] = 255;
        d[i + 1] = 45;
        d[i + 2] = 85;
        d[i + 3] = 225;
      }
    }
    ctx.putImageData(out, 0, 0);
    const pct = ((changed / Math.max(1, w * h)) * 100).toFixed(2);
    diffStats.textContent = `${pct}% Δ`;
    updateOverlayClipAndOpacity();
  }

  // ---- Changed nodes and edges -----------------------------------------------------------

  /** @type {Record<string, string>} */
  let labels = {};
  /** Set once the user opens or closes the list; until then it opens by itself when it fits. */
  let changesChoice = /** @type {boolean | undefined} */ (undefined);
  const CHANGE_KINDS = /** @type {const} */ (['added', 'removed', 'changed']);

  /** The copy of an element of a side-by-side pane inside the matching overlay layer. */
  function overlayTwin(/** @type {Element} */ el) {
    const before = canvasBefore.contains(el);
    const index = [...(before ? canvasBefore : canvasAfter).querySelectorAll('*')].indexOf(el);
    return (before ? overlayBefore : overlayAfter).querySelectorAll('*')[index];
  }

  function setChangesOpen(/** @type {boolean} */ open) {
    changesPanel.hidden = !open;
    changesBtn.setAttribute('aria-pressed', String(open));
    diffStage.classList.toggle('showChanges', open);
    if (viewportMode === 'auto_fit') {
      fitToStage();
    }
  }

  /** @param {any} node @param {string} key */
  const nodeName = (node, key) => node?.label || key;

  /** @param {any} link @param {any} graph */
  function edgeName(link, graph) {
    const [from, to] = link.direction === 'back' ? [link.to, link.from] : [link.from, link.to];
    const arrow = link.direction === 'both' ? '—' : '→';
    return `${nodeName(graph.nodes.get(from), from)} ${arrow} ${nodeName(graph.nodes.get(to), to)}`;
  }

  /** Main text and optional second line of one entry. @param {any} item @param {any} a @param {any} b */
  function describeChange(item, a, b) {
    const { before, after } = item;
    if (item.kind === 'node') {
      const title = nodeName(after || before, item.key);
      if (item.change !== 'changed') return { title, detail: '' };
      return { title, detail: before.label !== after.label ? `${before.label || '∅'} → ${after.label || '∅'}` : labels.content };
    }
    const title = after ? edgeName(after, b) : edgeName(before, a);
    if (item.change !== 'changed') return { title, detail: (after || before).label };
    const old = edgeName(before, a);
    return { title, detail: old !== title ? `${old} ⇒ ${title}` : `${before.label || '∅'} → ${after.label || '∅'}` };
  }

  /** Centers an element in every view, without changing the relative position of both versions. */
  function reveal(/** @type {Element} */ el) {
    if (zoom < 0.5) {
      zoomTo(0.8);
    }
    const shown = mode === 'side' ? el : overlayTwin(el);
    const pane = shown?.closest('.diffPane') || overlayView;
    if (!shown) return;
    const box = shown.getBoundingClientRect();
    const area = pane.getBoundingClientRect();
    panX += area.left + area.width / 2 - (box.left + box.width / 2);
    panY += area.top + area.height / 2 - (box.top + box.height / 2);
    viewportMode = 'manual';
    applyTransforms();
  }

  function showChanges() {
    const [a, b] = [canvasBefore, canvasAfter].map((canvas) => {
      const svg = canvas.querySelector(':scope > svg');
      return svg ? graphLib.build(svg) : null;
    });

    const comparable = Boolean(a && b && a.nodes.size + b.nodes.size > 0);
    const items = comparable ? graphLib.diff(a, b) : [];
    changesBtn.hidden = !comparable;
    changesCount.textContent = String(items.length);
    changesList.replaceChildren();
    if (comparable && items.length === 0) {
      const none = document.createElement('p');
      none.className = 'changesNone';
      none.textContent = labels.noChanges;
      changesList.append(none);
    }
    for (const kind of CHANGE_KINDS) {
      const group = items.filter((/** @type {any} */ item) => item.change === kind);
      if (group.length === 0) continue;
      const heading = document.createElement('h3');
      heading.textContent = `${labels[kind]} · ${group.length}`;
      heading.dataset.change = kind;
      const list = document.createElement('ul');
      for (const item of group) {
        /** @type {Element[]} */
        const els = [item.before, item.after].filter(Boolean).flatMap((part) => part.els || [part.el]);
        const all = els.flatMap((el) => [el, overlayTwin(el)]).filter(Boolean);
        all.forEach((el) => el.classList.add('diff-mark', `diff-${kind}`));
        const { title, detail } = describeChange(item, a, b);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.change = kind;
        const name = document.createElement('span');
        name.textContent = title;
        btn.append(name);
        if (detail) {
          const small = document.createElement('small');
          small.textContent = detail;
          btn.append(small);
        }
        btn.title = detail ? `${title}\n${detail}` : title;
        btn.addEventListener('click', () => {
          document.querySelectorAll('.diff-active').forEach((el) => el.classList.remove('diff-active'));
          changesList.querySelector('[aria-current]')?.removeAttribute('aria-current');
          btn.setAttribute('aria-current', 'true');
          all.forEach((el) => el.classList.add('diff-active'));
          reveal(els[els.length - 1]);
        });
        const li = document.createElement('li');
        li.append(btn);
        list.append(li);
      }
      changesList.append(heading, list);
    }
    setChangesOpen(comparable && (changesChoice ?? (items.length > 0 && document.body.clientWidth >= 720)));
  }

  changesBtn.addEventListener('click', () => {
    changesChoice = changesPanel.hidden;
    setChangesOpen(changesChoice);
  });

  // ---- Controls & synchronized pan/zoom -----------------------------------------------

  document.querySelectorAll('.diffModes button').forEach((b) => {
    const btn = /** @type {HTMLButtonElement} */ (b);
    btn.addEventListener('click', () => {
      if (btn.dataset.mode) {
        setMode(/** @type {'side' | 'swipe' | 'onion'} */ (btn.dataset.mode));
      }
    });
  });

  gitRefBtn.addEventListener('click', () => vscode.postMessage({ type: 'pickGitRef' }));
  $('prevFileBtn')?.addEventListener('click', () => {
    vscode.postMessage({ type: 'selectReviewFile', reviewIndex: (Number(fileQueueSelect.value) || 0) - 1 });
  });
  $('nextFileBtn')?.addEventListener('click', () => {
    vscode.postMessage({ type: 'selectReviewFile', reviewIndex: (Number(fileQueueSelect.value) || 0) + 1 });
  });
  fileQueueSelect?.addEventListener('change', () => {
    vscode.postMessage({ type: 'selectReviewFile', reviewIndex: Number(fileQueueSelect.value) || 0 });
  });
  pageSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'selectPage', pageIndex: Number(pageSelect.value) || 0 });
  });

  $('zoomInBtn').addEventListener('click', () => zoomTo(zoom * 1.25));
  $('zoomOutBtn').addEventListener('click', () => zoomTo(zoom / 1.25));
  zoomResetBtn.addEventListener('click', () => zoomTo(1));
  $('fitBtn').addEventListener('click', fitToStage);
  onionSlider.addEventListener('input', updateOverlayClipAndOpacity);
  pixelDiffBtn.addEventListener('click', () => {
    pixelDiffActive = !pixelDiffActive;
    pixelDiffBtn.classList.toggle('active', pixelDiffActive);
    pixelDiffBtn.setAttribute('aria-pressed', pixelDiffActive ? 'true' : 'false');
    if (pixelDiffActive) {
      void computePixelDiff();
    } else {
      diffStats.textContent = '';
      updateOverlayClipAndOpacity();
    }
  });

  /** @type {{ phase: 'idle' } | { phase: 'swiping' } | { phase: 'panning'; anchorX: number; anchorY: number }} */
  let gesture = { phase: 'idle' };

  const endSwipe = () => {
    if (gesture.phase === 'swiping') {
      gesture = { phase: 'idle' };
    }
  };
  swipeDivider.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    gesture = { phase: 'swiping' };
    swipeDivider.setPointerCapture(e.pointerId);
    swipeDivider.focus();
  });
  swipeDivider.addEventListener('pointermove', (e) => {
    if (gesture.phase !== 'swiping') {
      return;
    }
    const rect = overlayView.getBoundingClientRect();
    swipePct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    updateOverlayClipAndOpacity();
  });
  swipeDivider.addEventListener('pointerup', endSwipe);
  swipeDivider.addEventListener('pointercancel', endSwipe);
  swipeDivider.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      swipePct = Math.max(0, swipePct - step);
      updateOverlayClipAndOpacity();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      swipePct = Math.min(100, swipePct + step);
      updateOverlayClipAndOpacity();
    }
  });

  const endPan = () => {
    if (gesture.phase === 'panning') {
      gesture = { phase: 'idle' };
    }
  };
  diffStage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('#swipeDivider'))) {
      return;
    }
    gesture = { phase: 'panning', anchorX: e.clientX - panX, anchorY: e.clientY - panY };
    diffStage.setPointerCapture(e.pointerId);
  });
  diffStage.addEventListener('pointermove', (e) => {
    if (gesture.phase !== 'panning') {
      return;
    }
    panX = e.clientX - gesture.anchorX;
    panY = e.clientY - gesture.anchorY;
    viewportMode = 'manual';
    applyTransforms();
  });
  diffStage.addEventListener('pointerup', endPan);
  diffStage.addEventListener('pointercancel', endPan);
  diffStage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const refPane =
          mode === 'side' && e.target instanceof Element && e.target.closest('.diffPane')
            ? /** @type {HTMLElement} */ (e.target.closest('.diffPane'))
            : overlayView;
        const rect = refPane.getBoundingClientRect();
        zoomTo(zoom * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top);
      } else {
        panX -= e.deltaX;
        panY -= e.deltaY;
        viewportMode = 'manual';
        applyTransforms();
      }
    },
    { passive: false },
  );

  window.addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range');
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing) {
      return;
    }
    if (e.key === '1') setMode('side');
    else if (e.key === '2') setMode('swipe');
    else if (e.key === '3') setMode('onion');
    else if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.25);
    else if (e.key === '-') zoomTo(zoom / 1.25);
    else if (e.key === '0') zoomTo(1);
    else if (e.key === 'f') fitToStage();
    else if (e.key === 'c' && !changesBtn.hidden) changesBtn.click();
    else if (e.key === '[' && !fileQueueWrap.hidden) $('prevFileBtn').click();
    else if (e.key === ']' && !fileQueueWrap.hidden) $('nextFileBtn').click();
    else return;
    e.preventDefault();
  });

  window.addEventListener('resize', () => {
    if (viewportMode === 'auto_fit') {
      fitToStage();
    }
  });

  window.addEventListener('message', async (ev) => {
    const msg = ev.data;
    if (!msg || msg.type !== 'loadDiff') {
      return;
    }
    if (msg.labels) {
      const L = (labels = msg.labels);
      const modeBtns = document.querySelectorAll('.diffModes button');
      modeBtns.forEach((b) => {
        const btn = /** @type {HTMLButtonElement} */ (b);
        const text = L[/** @type {string} */ (btn.dataset.mode)];
        setLabel(btn, text);
        if (text) btn.title = btn.title.replace(/^.*(?= \(\d\)$)/, () => text);
      });
      if (L.zoomOut) $('zoomOutBtn').title = L.zoomOut;
      if (L.zoomReset) zoomResetBtn.title = L.zoomReset;
      if (L.zoomIn) $('zoomInBtn').title = L.zoomIn;
      setLabel($('fitBtn'), L.fit);
      if (L.opacity) $('lblOpacity').textContent = L.opacity;
      setLabel(pixelDiffBtn, L.pixelDiff);
      setLabel(changesBtn, L.changes);
      if (L.emptyText) emptyLabel = L.emptyText;
    } else if (msg.emptyText) {
      emptyLabel = msg.emptyText;
    }

    gitRefBtn.hidden = !msg.isGit;
    if (msg.isGit && msg.gitRef) {
      setLabel(gitRefBtn, msg.gitRef);
    }

    if (fileQueueWrap && fileQueueSelect) {
      if (Array.isArray(msg.reviewFiles) && msg.reviewFiles.length > 1) {
        fileQueueWrap.hidden = false;
        fileQueueSelect.replaceChildren(
          ...msg.reviewFiles.map((rel, idx) => {
            const opt = document.createElement('option');
            opt.value = String(idx);
            opt.textContent = `${idx + 1}/${msg.reviewFiles.length}: ${rel}`;
            opt.selected = idx === msg.reviewIndex;
            return opt;
          }),
        );
      } else {
        fileQueueWrap.hidden = true;
      }
    }

    if (Array.isArray(msg.pages) && msg.pages.length > 1) {
      pageSelect.hidden = false;
      pageSelect.replaceChildren(
        ...msg.pages.map((name, i) => {
          const opt = document.createElement('option');
          opt.value = String(i);
          opt.textContent = `${i + 1}/${msg.pages.length}: ${name}`;
          opt.selected = i === msg.pageIndex;
          return opt;
        }),
      );
    } else {
      pageSelect.hidden = true;
    }

    badgeBefore.textContent = msg.before?.label || 'Before';
    badgeAfter.textContent = msg.after?.label || 'After';

    const epoch = ++loadEpoch;
    const usesMermaid = [msg.before, msg.after].some((side) => side && !side.empty && side.renderKind === 'mermaid');
    const mermaidReady = usesMermaid ? loadMermaid(msg.mermaidTheme, msg.mermaidLook) : undefined;
    const [visA, visB] = await Promise.all([
      resolveSideVisual(msg.before, mermaidReady),
      resolveSideVisual(msg.after, mermaidReady),
    ]);
    if (epoch !== loadEpoch) {
      return;
    }
    renderedBefore = visA?.svgOrDataUri ? { svgOrDataUri: visA.svgOrDataUri, isPng: visA.isPng } : null;
    renderedAfter = visB?.svgOrDataUri ? { svgOrDataUri: visB.svgOrDataUri, isPng: visB.isPng } : null;

    natural = {
      width: Math.max(visA?.width || 0, visB?.width || 0, 320),
      height: Math.max(visA?.height || 0, visB?.height || 0, 220),
    };

    mountVisual(canvasBefore, visA);
    mountVisual(canvasAfter, visB);
    mountVisual(overlayBefore, visA);
    mountVisual(overlayAfter, visB);
    fitToStage();
    showChanges();
    if (mode === 'onion' && pixelDiffActive) {
      void computePixelDiff();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
