// @ts-check
// Slide-in Settings Drawer shared by Draw.io custom editors, Diagram Previews, and the
// standalone DrawNext Settings view. Uses pure DOM construction (no innerHTML) and
// host-injected bilingual dictionaries (简体中文 / English).
(function () {
  /** @type {Record<'en' | 'zh-cn', Record<string, string>>} */
  const FALLBACK_STRINGS = {
    en: { title: 'DrawNext Settings', close: 'Close (Esc)', openVscodeSettings: 'Open Full DrawNext Settings in VS Code' },
    'zh-cn': { title: 'DrawNext 设置', close: '关闭 (Esc)', openVscodeSettings: '在 VS Code 设置页中查看全部 DrawNext 配置' },
  };

  /**
   * Safe DOM element factory without innerHTML.
   * @template {keyof HTMLElementTagNameMap} K
   * @param {K} tag
   * @param {Record<string, any> | null} [props]
   * @param {...(Node | string | null | undefined | false)} children
   * @returns {HTMLElementTagNameMap[K]}
   */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) {
          continue;
        }
        if (k === 'className') {
          el.className = String(v);
        } else if (k === 'dataset' && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v)) {
            if (dv !== undefined) {
              el.dataset[dk] = String(dv);
            }
          }
        } else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'placeholder' || k === 'type' || k === 'name' || k === 'title') {
          // @ts-ignore direct DOM property assignment
          el[k] = v;
        } else if (k.startsWith('on') && typeof v === 'function') {
          el.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          el.setAttribute(k, v === true ? '' : String(v));
        }
      }
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) {
        continue;
      }
      el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return el;
  }

  function createCloseIconSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute(
      'd',
      'M8 8.707l3.646 3.647.708-.707L8.707 8l3.647-3.646-.707-.708L8 7.293 4.354 3.646l-.707.708L7.293 8l-3.646 3.646.707.708L8 8.707z',
    );
    svg.appendChild(p);
    return svg;
  }

  function createSearchIconSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'aria-hidden': 'true' })) {
      svg.setAttribute(k, v);
    }
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M21 21l-6 -6');
    svg.appendChild(p);
    return svg;
  }

  /** Setting id -> where its value lives in the settings snapshot. @type {Record<string, [string, string]>} */
  const STATE_PATHS = {
    'ai.provider': ['ai', 'provider'],
    'ai.baseUrl': ['ai', 'baseUrl'],
    'ai.model': ['ai', 'model'],
    'mermaid.theme': ['preview', 'mermaidTheme'],
    'mermaid.look': ['preview', 'mermaidLook'],
    'preview.pngScale': ['preview', 'pngScale'],
    'preview.pngTransparent': ['preview', 'pngTransparent'],
    'preview.followActiveEditor': ['preview', 'followActiveEditor'],
    'preview.syncWithCodeCursor': ['preview', 'syncWithCodeCursor'],
    'preview.debounce': ['preview', 'debounce'],
    'codeLinks.checkBrokenLinks': ['preview', 'checkBrokenLinks'],
    'codeLinks.syncOnFileRename': ['preview', 'syncOnFileRename'],
    'editor.codeLens': ['preview', 'codeLens'],
    'toolbar.showQuickMenu': ['preview', 'showQuickMenu'],
    'plantuml.render': ['plantuml', 'render'],
    'plantuml.server': ['plantuml', 'server'],
    'plantuml.jar': ['plantuml', 'jar'],
    'd2.path': ['plantuml', 'd2Path'],
    exportOnSave: ['plantuml', 'exportOnSave'],
    exportOnSaveOutDir: ['plantuml', 'exportOnSaveOutDir'],
    'markdown.mermaid': ['plantuml', 'markdownMermaid'],
    'markdown.plantuml': ['plantuml', 'markdownPlantuml'],
    'markdown.dot': ['plantuml', 'markdownDot'],
    'markdown.wavedrom': ['plantuml', 'markdownWavedrom'],
    'markdown.d2': ['plantuml', 'markdownD2'],
  };

  /** @param {any} snapshot @param {string} key */
  function readSetting(snapshot, key) {
    if (key === 'language') {
      return snapshot.language;
    }
    const [group, prop] = STATE_PATHS[key] || ['drawio', key.replace(/^drawio\./, '')];
    return snapshot[group]?.[prop];
  }

  /**
   * @param {{ postMessage: (msg: any) => void, standalone?: boolean, onVisibilityChange?: (open: boolean) => void }} opts
   */
  function createDrawNextSettingsDrawer(opts) {
    const standalone = opts.standalone === true;
    /** @type {any} */
    let state = null;
    let visible = standalone;

    const backdrop = h('div', { id: 'settingsBackdrop' });
    if (!standalone) {
      document.body.appendChild(backdrop);
    }

    const titleEl = h('h2', { id: 'settingsTitle' });
    const zhQuickBtn = h('button', { type: 'button', role: 'radio', dataset: { fid: 'lang-zh' } }, '中');
    const enQuickBtn = h('button', { type: 'button', role: 'radio', dataset: { fid: 'lang-en' } }, 'EN');
    const langQuick = h('div', { id: 'settingsLangQuick', role: 'radiogroup' }, zhQuickBtn, enQuickBtn);
    const closeBtn = standalone ? null : h('button', { type: 'button', id: 'settingsClose' }, createCloseIconSvg());
    const headerEl = h('div', { id: 'settingsHeader' }, titleEl, langQuick, closeBtn);
    const searchInput = h('input', { type: 'text', id: 'settingsSearch', spellcheck: 'false', autocomplete: 'off' });
    const navEl = h('nav', { id: 'settingsNav' });
    const toolsEl = h('div', { id: 'settingsTools' }, h('div', { className: 'settingsSearchBox' }, createSearchIconSvg(), searchInput), navEl);
    const emptyEl = h('p', { id: 'settingsEmpty', role: 'status' });
    emptyEl.hidden = true;
    const savedEl = h('span', { id: 'settingsSaved', role: 'status' });
    const contentEl = h('div', { id: 'settingsContent' });
    const openExtBtn = h('button', { type: 'button', id: 'openExtSettingsBtn', className: 'settingsLink' });
    const footerEl = h('div', { id: 'settingsFooter' }, openExtBtn, savedEl);

    const widget = h(
      'div',
      {
        id: 'settingsWidget',
        className: standalone ? 'standalone active' : '',
        role: standalone ? 'region' : 'dialog',
        'aria-modal': standalone ? undefined : 'true',
        'aria-labelledby': 'settingsTitle',
      },
      headerEl,
      toolsEl,
      contentEl,
      footerEl,
    );
    document.body.appendChild(widget);

    /** @type {HTMLElement | null} */
    let previouslyFocused = null;

    /** @returns {'en' | 'zh-cn'} */
    function activeLang() {
      if (!state) {
        return 'en';
      }
      if (state.language === 'Simplified Chinese') {
        return 'zh-cn';
      }
      if (state.language === 'English') {
        return 'en';
      }
      return /^zh\b/i.test(state.vscodeLanguage || '') ? 'zh-cn' : 'en';
    }

    /**
     * @param {string} key
     * @param {string | number} [arg0]
     */
    function tr(key, arg0) {
      const lang = activeLang();
      const dict = (state && state.i18n && state.i18n[lang]) || FALLBACK_STRINGS[lang] || FALLBACK_STRINGS.en;
      const enDict = (state && state.i18n && state.i18n.en) || FALLBACK_STRINGS.en;
      const raw = dict[key] || enDict[key] || key;
      return arg0 !== undefined ? raw.replace('{0}', String(arg0)) : raw;
    }

    /** Update still waiting for the host to echo it back. @type {{ key: string, value: any } | null} */
    let pendingSave = null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let savedTimer;

    /** Shown once the host reports the new value, not merely after sending it. */
    function flashSaved() {
      savedEl.textContent = tr('saved');
      savedEl.classList.add('visible');
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => {
        savedEl.classList.remove('visible');
        savedEl.textContent = '';
      }, 1600);
    }

    /** @param {string} key @param {any} value */
    function sendUpdate(key, value) {
      if (!state) {
        return;
      }
      let next = value;
      if (key === 'preview.pngScale') {
        next = Number(value);
      } else if (key === 'preview.debounce') {
        next = value === '' ? null : Math.max(0, Math.round(Number(value) || 0));
      }
      if (key === 'language') {
        state.language = next;
        state.resolvedLanguage = activeLang();
      } else {
        const [group, prop] = STATE_PATHS[key] || ['drawio', key.replace(/^drawio\./, '')];
        if (state[group]) {
          state[group][prop] = next;
        }
      }
      pendingSave = { key, value: next };
      opts.postMessage({ type: 'updateSetting', key, value });
      renderPreservingFocus();
    }

    /**
     * Radio group with a single tab stop; arrow keys move and select (WAI-ARIA radio pattern).
     * @param {HTMLElement} group
     */
    function radioKeys(group) {
      group.addEventListener('keydown', (e) => {
        const radios = /** @type {HTMLButtonElement[]} */ (Array.from(group.querySelectorAll('[role="radio"]')));
        const idx = radios.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (idx < 0 || step === 0) {
          return;
        }
        e.preventDefault();
        const next = radios[(idx + step + radios.length) % radios.length];
        next.focus();
        next.click();
      });
    }

    /**
     * @param {string} setting
     * @param {Array<[string, string]>} items
     * @param {string} current
     */
    function buildSegmented(setting, items, current) {
      const group = h(
        'div',
        { className: 'settingsSegmented', role: 'radiogroup', dataset: { setting } },
        ...items.map(([val, label], index) => {
          const sel = String(val) === String(current);
          const known = items.some(([v]) => String(v) === String(current));
          return h(
            'button',
            {
              type: 'button',
              role: 'radio',
              'aria-checked': String(sel),
              tabindex: sel || (!known && index === 0) ? '0' : '-1',
              className: sel ? 'settingsSegment selected' : 'settingsSegment',
              dataset: { value: val, fid: `${setting}=${val}` },
              onClick: () => {
                if (!sel) {
                  sendUpdate(setting, val);
                }
              },
            },
            label,
          );
        }),
      );
      radioKeys(group);
      return group;
    }

    /**
     * Label + segmented control row; the visible label names the radio group.
     * @param {string} label
     * @param {string} setting
     * @param {Array<[string, string]>} items
     * @param {string} current
     */
    function buildSegmentedRow(label, setting, items, current) {
      const id = `dgLabel-${setting}`;
      const group = buildSegmented(setting, items, current);
      group.setAttribute('aria-labelledby', id);
      return h('div', { className: 'settingsRow', dataset: { search: '' } }, h('span', { className: 'settingsLabel', id }, label), group);
    }

    /**
     * shadcn Field + Switch: the whole row is the label, the switch sits at its end.
     * @param {string} setting
     * @param {string} label
     * @param {boolean} checked
     */
    function buildSwitch(setting, label, checked) {
      const input = h('input', {
        type: 'checkbox',
        role: 'switch',
        className: 'settingsSwitch',
        checked: Boolean(checked),
        dataset: { setting, fid: setting },
        onChange: () => sendUpdate(setting, input.checked),
      });
      return h('label', { className: 'settingsSwitchRow', dataset: { search: '' } }, h('span', null, label), input);
    }

    /**
     * Label + text field, laid out as one searchable grid row.
     * @param {string} label
     * @param {HTMLInputElement} input
     */
    function buildField(label, input) {
      input.id = `dgField-${input.dataset.textSetting}`;
      return h('div', { className: 'settingsField', dataset: { search: '' } }, h('label', { className: 'settingsKey', for: input.id }, label), input);
    }

    /**
     * @param {string} setting
     * @param {string} currentVal
     * @param {string} placeholder
     * @param {boolean} disabled
     */
    function buildTextInput(setting, currentVal, placeholder, disabled) {
      const input = h('input', {
        type: setting === 'preview.debounce' ? 'number' : 'text',
        min: setting === 'preview.debounce' ? '0' : undefined,
        step: setting === 'preview.debounce' ? '50' : undefined,
        className: 'settingsInput',
        value: String(currentVal || ''),
        placeholder,
        spellcheck: 'false',
        disabled,
        dataset: { textSetting: setting, fid: setting },
        onChange: () => sendUpdate(setting, input.value.trim()),
        onKeydown: (/** @type {KeyboardEvent} */ e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            // Commit without leaving the field; the change event would also fire on blur.
            e.preventDefault();
            if (input.value.trim() !== String(currentVal || '')) {
              sendUpdate(setting, input.value.trim());
            }
          }
        },
      });
      return input;
    }

    function renderPreservingFocus() {
      const prevScroll = contentEl.scrollTop;
      const active = document.activeElement;
      const fid = active instanceof HTMLElement && widget.contains(active) ? active.dataset.fid : undefined;
      const typed =
        active instanceof HTMLInputElement && active.dataset.textSetting
          ? { value: active.value, start: active.selectionStart, end: active.selectionEnd }
          : null;

      render();
      applyFilter();
      contentEl.scrollTop = prevScroll;

      if (!fid) {
        return;
      }
      const restored = /** @type {HTMLElement | null} */ (widget.querySelector(`[data-fid="${CSS.escape(fid)}"]`));
      restored?.focus({ preventScroll: true });
      if (typed && restored instanceof HTMLInputElement) {
        restored.value = typed.value;
        if (typed.start !== null && typed.end !== null) {
          restored.setSelectionRange(typed.start, typed.end);
        }
      }
    }

    /** Hides rows, then sections, that do not match the search box. */
    function applyFilter() {
      const words = searchInput.value.toLowerCase().split(/\s+/).filter(Boolean);
      let any = false;
      for (const section of /** @type {NodeListOf<HTMLElement>} */ (contentEl.querySelectorAll('.settingsSection'))) {
        const heading = (section.querySelector('h3')?.textContent || '').toLowerCase();
        let visible = 0;
        for (const row of /** @type {NodeListOf<HTMLElement>} */ (section.querySelectorAll('[data-search]'))) {
          const text = `${heading} ${row.textContent || ''} ${row.dataset.search || ''}`.toLowerCase();
          row.hidden = !words.every((w) => text.includes(w));
          visible += row.hidden ? 0 : 1;
        }
        for (const group of /** @type {NodeListOf<HTMLElement>} */ (section.querySelectorAll('.settingsCard, .settingsSwitches'))) {
          group.hidden = !group.querySelector('[data-search]:not([hidden])');
        }
        section.hidden = visible === 0;
        any = any || visible > 0;
      }
      emptyEl.hidden = any;
      navEl.hidden = words.length > 0;
    }

    /** Marks the section currently at the top of the scroll area. */
    function syncNav() {
      const sections = /** @type {HTMLElement[]} */ (Array.from(contentEl.querySelectorAll('.settingsSection')));
      const top = contentEl.getBoundingClientRect().top + 40;
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= top) current = section;
      }
      if (contentEl.scrollTop > 0 && contentEl.scrollTop + contentEl.clientHeight >= contentEl.scrollHeight - 2) {
        current = sections[sections.length - 1];
      }
      navEl.querySelectorAll('button').forEach((btn) => {
        if (btn.dataset.target === current?.id) btn.setAttribute('aria-current', 'true');
        else btn.removeAttribute('aria-current');
      });
    }

    function render() {
      if (!state) {
        return;
      }
      const eff = activeLang();
      titleEl.textContent = tr('title');
      if (closeBtn) {
        closeBtn.title = tr('close');
        closeBtn.setAttribute('aria-label', tr('close'));
      }
      searchInput.placeholder = tr('search');
      searchInput.setAttribute('aria-label', tr('search'));
      emptyEl.textContent = tr('noMatch');
      langQuick.setAttribute('aria-label', tr('navLang'));
      openExtBtn.textContent = tr('openVscodeSettings');

      for (const [btn, lang] of /** @type {Array<[HTMLButtonElement, string]>} */ ([
        [zhQuickBtn, 'zh-cn'],
        [enQuickBtn, 'en'],
      ])) {
        btn.classList.toggle('selected', eff === lang);
        btn.setAttribute('aria-checked', String(eff === lang));
        btn.tabIndex = eff === lang ? 0 : -1;
      }

      const vscodeDisplay = /^zh\b/i.test(state.vscodeLanguage || '') ? '简体中文' : 'English';
      const langOptions = [
        ['Auto', tr('langFollow', vscodeDisplay)],
        ['Simplified Chinese', '简体中文'],
        ['English', 'English'],
      ];
      const untrusted = !state.isTrusted;

      // 1. Language section
      const secLang = h(
        'div',
        { className: 'settingsSection', id: 'dgSection-language' },
        h('h3', null, tr('secLang')),
        h(
          'div',
          { className: 'settingsChoices', role: 'radiogroup', 'aria-label': tr('secLang'), dataset: { search: 'language 语言' } },
          ...langOptions.map(([val, label]) => {
            const sel = state.language === val;
            const radio = h('input', {
              type: 'radio',
              name: 'dgLanguage',
              value: val,
              checked: sel,
              dataset: { fid: `language=${val}` },
              onChange: () => {
                if (radio.checked) {
                  sendUpdate('language', val);
                }
              },
            });
            return h('label', { className: sel ? 'settingsChoice selected' : 'settingsChoice' }, radio, h('span', null, label));
          }),
        ),
      );

      // 1b. AI Diagram Assistant section
      let secAi = null;
      if (state.ai) {
        const ai = state.ai;
        const providers = Array.isArray(ai.providers) ? ai.providers : [];
        const selectedPreset = providers.find((/** @type {any} */ p) => p.id === ai.provider) || null;
        const providerSelect = /** @type {HTMLSelectElement} */ (
          h(
            'select',
            {
              className: 'settingsSelect',
              id: 'dgField-ai.provider',
              dataset: { fid: 'ai.provider' },
              onChange: () => sendUpdate('ai.provider', providerSelect.value),
            },
            ...providers.map((/** @type {any} */ p) =>
              h('option', { value: p.id, selected: p.id === ai.provider }, p.name || p.id),
            ),
          )
        );
        providerSelect.value = ai.provider || 'VS Code';

        const isBuiltIn = ai.provider === 'VS Code';
        const keyBadgeText = isBuiltIn
          ? tr('aiKeyNotNeeded')
          : ai.hasApiKey
            ? tr('aiKeyStored')
            : ai.requiresApiKey
              ? tr('aiKeyMissing')
              : tr('aiKeyNotNeeded');

        secAi = h(
          'div',
          { className: 'settingsSection', id: 'dgSection-ai' },
          h('h3', null, tr('secAi')),
          h(
            'div',
            { className: 'settingsRow', dataset: { search: '' } },
            h('label', { className: 'settingsLabel', for: 'dgField-ai.provider' }, tr('lblAiProvider')),
            providerSelect,
            h(
              'button',
              {
                type: 'button',
                className: 'settingsActionBtn',
                onClick: () => opts.postMessage({ type: 'drawerAction', action: 'openAiStudio' }),
              },
              tr('btnOpenAiStudio'),
            ),
          ),
          h(
            'div',
            { className: 'settingsCard' },
            h(
              'div',
              { className: 'settingsOfflineRow', dataset: { search: '' } },
              h('span', { className: ai.hasApiKey ? 'settingsBadge ready' : 'settingsBadge' }, keyBadgeText),
              h(
                'div',
                { className: 'settingsActionGroup' },
                !isBuiltIn &&
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'settingsActionBtn',
                      onClick: () => opts.postMessage({ type: 'drawerAction', action: 'setAiApiKey' }),
                    },
                    tr('btnSetApiKey'),
                  ),
                !isBuiltIn &&
                  ai.hasApiKey &&
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'settingsActionBtn danger',
                      onClick: () => opts.postMessage({ type: 'drawerAction', action: 'clearAiApiKey' }),
                    },
                    tr('btnClearApiKey'),
                  ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'settingsActionBtn',
                    onClick: () => opts.postMessage({ type: 'drawerAction', action: 'discoverAiModels' }),
                  },
                  tr('btnDiscoverModels'),
                ),
              ),
            ),
            h(
              'div',
              { className: 'settingsGrid' },
              !isBuiltIn &&
                buildField(
                  tr('lblAiBaseUrl'),
                  buildTextInput(
                    'ai.baseUrl',
                    ai.baseUrl || '',
                    (selectedPreset && selectedPreset.defaultBaseUrl) || tr('phAiBaseUrl'),
                    untrusted,
                  ),
                ),
              buildField(
                tr('lblAiModel'),
                buildTextInput(
                  'ai.model',
                  ai.model || '',
                  (selectedPreset && selectedPreset.defaultModel) || tr('phAiModel'),
                  false,
                ),
              ),
            ),
          ),
        );
      }

      // 2. Draw.io section (including Offline Engine Pack manager)
      const packInstalled = Boolean(state.drawio.offlinePackInstalled);
      const offlineCard = h(
        'div',
        { className: 'settingsCard' },
        h(
          'div',
          { className: 'settingsOfflineRow', dataset: { search: '' } },
          h(
            'span',
            { className: packInstalled ? 'settingsBadge ready' : 'settingsBadge' },
            packInstalled ? tr('offlineInstalled', state.drawio.offlinePackFiles || 1) : tr('offlineMissing'),
          ),
          h(
            'div',
            { className: 'settingsActionGroup' },
            h(
              'button',
              {
                type: 'button',
                className: 'settingsActionBtn',
                disabled: untrusted,
                onClick: () => opts.postMessage({ type: 'drawerAction', action: 'downloadOfflinePack' }),
              },
              tr('btnDownloadPack'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'settingsActionBtn',
                onClick: () => opts.postMessage({ type: 'drawerAction', action: 'importOfflinePack' }),
              },
              tr('btnImportPack'),
            ),
            packInstalled &&
              h(
                'button',
                {
                  type: 'button',
                  className: 'settingsActionBtn danger',
                  onClick: () => opts.postMessage({ type: 'drawerAction', action: 'removeOfflinePack' }),
                },
                tr('btnRemovePack'),
              ),
          ),
        ),
        h(
          'div',
          { className: 'settingsGrid' },
          buildField(tr('lblDrawioUrl'), buildTextInput('drawio.url', state.drawio.url, 'https://embed.diagrams.net/', untrusted)),
        ),
      );

      const secDrawio = h(
        'div',
        { className: 'settingsSection', id: 'dgSection-drawio' },
        h('h3', null, tr('secDrawio')),
        buildSegmentedRow(
          tr('lblTheme'),
          'drawio.theme',
          [
            ['auto', tr('optAuto')],
            ['light', tr('optLight')],
            ['dark', tr('optDark')],
          ],
          state.drawio.theme,
        ),
        buildSegmentedRow(
          tr('lblUi'),
          'drawio.ui',
          [
            ['kennedy', tr('uiKennedy')],
            ['simple', tr('uiSimple')],
            ['min', tr('uiMin')],
            ['atlas', tr('uiAtlas')],
            ['sketch', tr('uiSketch')],
          ],
          state.drawio.ui,
        ),
        buildSegmentedRow(
          tr('lblSvgColor'),
          'drawio.svgColorScheme',
          [
            ['auto', tr('svgAuto')],
            ['light', tr('svgLight')],
            ['dark', tr('svgDark')],
          ],
          state.drawio.svgColorScheme,
        ),
        buildSegmentedRow(
          tr('lblOfflineMode'),
          'drawio.offlineMode',
          [
            ['auto', tr('offAuto')],
            ['online', tr('offOnline')],
            ['offline', tr('offLocal')],
          ],
          state.drawio.offlineMode || 'auto',
        ),
        h(
          'div',
          { className: 'settingsSwitches' },
          buildSwitch('drawio.hideGithubIcon', tr('chkHideGh'), state.drawio.hideGithubIcon),
          buildSwitch('drawio.vscodeShortcuts', tr('chkShortcuts'), state.drawio.vscodeShortcuts),
          buildSwitch('drawio.autoLoadWorkspaceLibrary', tr('chkAutoWorkspaceLib'), state.drawio.autoLoadWorkspaceLibrary),
        ),
        offlineCard,
      );

      // 3. Mermaid & Preview section
      const secPreview = h(
        'div',
        { className: 'settingsSection', id: 'dgSection-preview' },
        h('h3', null, tr('secPreview')),
        buildSegmentedRow(
          tr('lblMermaidTheme'),
          'mermaid.theme',
          [
            ['auto', tr('optAuto')],
            ['default', tr('mmdDefault')],
            ['dark', tr('optDark')],
            ['forest', tr('mmdForest')],
            ['neutral', tr('mmdNeutral')],
          ],
          state.preview.mermaidTheme,
        ),
        buildSegmentedRow(
          tr('lblMermaidLook'),
          'mermaid.look',
          [
            ['classic', tr('lookClassic')],
            ['handDrawn', tr('lookHandDrawn')],
          ],
          state.preview.mermaidLook || 'classic',
        ),
        buildSegmentedRow(
          tr('lblPngScale'),
          'preview.pngScale',
          [
            ['1', '1x'],
            ['2', '2x (Retina)'],
            ['3', '3x'],
            ['4', '4x'],
          ],
          String(state.preview.pngScale),
        ),
        h(
          'div',
          { className: 'settingsSwitches' },
          buildSwitch('preview.followActiveEditor', tr('chkFollow'), state.preview.followActiveEditor),
          buildSwitch('preview.syncWithCodeCursor', tr('chkSyncCursor'), state.preview.syncWithCodeCursor),
          buildSwitch('codeLinks.checkBrokenLinks', tr('chkCheckLinks'), state.preview.checkBrokenLinks),
          buildSwitch('codeLinks.syncOnFileRename', tr('chkRenameSync'), state.preview.syncOnFileRename),
          buildSwitch('preview.pngTransparent', tr('chkTransparent'), state.preview.pngTransparent),
          buildSwitch('editor.codeLens', tr('chkCodeLens'), state.preview.codeLens),
          buildSwitch('toolbar.showQuickMenu', tr('chkQuickMenu'), state.preview.showQuickMenu),
        ),
        h(
          'div',
          { className: 'settingsCard' },
          h(
            'div',
            { className: 'settingsGrid' },
            buildField(tr('lblDebounce'), buildTextInput('preview.debounce', String(state.preview.debounce ?? ''), tr('phDebounce'), false)),
          ),
        ),
      );

      // 4. PlantUML & Markdown section
      const secPlantuml = h(
        'div',
        { className: 'settingsSection', id: 'dgSection-plantuml' },
        h('h3', null, tr('secPlantuml')),
        buildSegmentedRow(
          tr('lblRender'),
          'plantuml.render',
          [
            ['auto', tr('rndAuto')],
            ['local', tr('rndLocal')],
            ['server', tr('rndServer')],
          ],
          state.plantuml.render,
        ),
        buildSegmentedRow(
          tr('lblExportSave'),
          'exportOnSave',
          [
            ['off', tr('expOff')],
            ['svg', 'SVG'],
            ['png', 'PNG'],
            ['pdf', 'PDF'],
          ],
          state.plantuml.exportOnSave,
        ),
        h(
          'div',
          { className: 'settingsSwitches' },
          buildSwitch('markdown.mermaid', tr('chkMdMermaid'), state.plantuml.markdownMermaid),
          buildSwitch('markdown.plantuml', tr('chkMdPlantuml'), state.plantuml.markdownPlantuml),
          buildSwitch('markdown.dot', tr('chkMdDot'), state.plantuml.markdownDot),
          buildSwitch('markdown.wavedrom', tr('chkMdWaveDrom'), state.plantuml.markdownWavedrom),
          buildSwitch('markdown.d2', tr('chkMdD2'), state.plantuml.markdownD2 !== false),
        ),
        h(
          'div',
          { className: 'settingsCard' },
          h(
            'div',
            { className: 'settingsGrid' },
            buildField(tr('lblPumlServer'), buildTextInput('plantuml.server', state.plantuml.server, 'https://www.plantuml.com/plantuml', untrusted)),
            buildField(tr('lblPumlJar'), buildTextInput('plantuml.jar', state.plantuml.jar, tr('phJar'), untrusted)),
            buildField(tr('lblD2Path'), buildTextInput('d2.path', state.plantuml.d2Path || '', tr('phD2Path'), untrusted)),
            buildField(tr('lblExportOutDir'), buildTextInput('exportOnSaveOutDir', state.plantuml.exportOnSaveOutDir || '', tr('phExportOutDir'), untrusted)),
          ),
          untrusted && h('p', { className: 'settingsNote' }, tr('untrustedNote')),
        ),
      );

      const sections = [secLang, ...(secAi ? [secAi] : []), secDrawio, secPreview, secPlantuml];
      contentEl.replaceChildren(...sections, emptyEl);
      const names = { language: 'navLang', ai: 'navAi', drawio: 'navDrawio', preview: 'navPreview', plantuml: 'navPlantuml' };
      navEl.replaceChildren(
        ...sections.map((section) =>
          h(
            'button',
            {
              type: 'button',
              dataset: { target: section.id, fid: `nav-${section.id}` },
              onClick: () => section.scrollIntoView({ block: 'start', behavior: reducedMotion.matches ? 'auto' : 'smooth' }),
            },
            tr(names[/** @type {keyof typeof names} */ (section.id.replace('dgSection-', ''))]),
          ),
        ),
      );
      navEl.setAttribute('aria-label', tr('title'));
      syncNav();
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    contentEl.addEventListener('scroll', syncNav, { passive: true });
    searchInput.addEventListener('input', () => {
      applyFilter();
      contentEl.scrollTop = 0;
      syncNav();
    });
    radioKeys(langQuick);

    zhQuickBtn.addEventListener('click', () => sendUpdate('language', 'Simplified Chinese'));
    enQuickBtn.addEventListener('click', () => sendUpdate('language', 'English'));
    openExtBtn.addEventListener('click', () => opts.postMessage({ type: 'openExtensionSettings' }));

    function open() {
      if (standalone || visible) {
        return;
      }
      previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      visible = true;
      widget.classList.add('transition', 'active');
      backdrop.classList.add('active');
      opts.postMessage({ type: 'requestSettings' });
      opts.onVisibilityChange?.(true);
      setTimeout(() => {
        (closeBtn || zhQuickBtn).focus();
      }, 20);
    }

    function close() {
      if (standalone || !visible) {
        return;
      }
      visible = false;
      widget.classList.add('transition');
      widget.classList.remove('active');
      backdrop.classList.remove('active');
      opts.onVisibilityChange?.(false);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
      previouslyFocused = null;
    }

    function toggle() {
      if (visible) {
        close();
      } else {
        open();
      }
    }

    closeBtn?.addEventListener('click', close);
    backdrop.addEventListener('click', close);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing && searchInput.value && document.activeElement === searchInput) {
        // First Esc clears the search, the next one closes the drawer.
        e.preventDefault();
        searchInput.value = '';
        applyFilter();
        return;
      }
      if (!visible || standalone) {
        return;
      }
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Tab') {
        // Modal dialog: keep Tab inside the drawer.
        const stops = /** @type {HTMLElement[]} */ (
          Array.from(widget.querySelectorAll('button, input, select'))
        ).filter((el) => el.tabIndex >= 0 && !(/** @type {HTMLButtonElement} */ (el).disabled) && el.getClientRects().length > 0);
        const first = stops[0];
        const last = stops[stops.length - 1];
        const inside = widget.contains(document.activeElement);
        if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === last) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }
    });

    return {
      open,
      close,
      toggle,
      isOpen: () => visible,
      /** @param {any} nextState */
      setState(nextState) {
        state = nextState;
        const saved = pendingSave && String(readSetting(nextState, pendingSave.key)) === String(pendingSave.value);
        if (saved) {
          pendingSave = null;
          flashSaved();
        }
        renderPreservingFocus();
      },
    };
  }

  // @ts-ignore attach to window for webviews
  window.createDrawNextSettingsDrawer = createDrawNextSettingsDrawer;
})();
