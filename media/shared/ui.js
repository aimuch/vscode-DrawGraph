// @ts-check
// Interaction primitives shared by the webviews: dropdown menus, arrow-key navigation and the
// command palette. They follow the WAI-ARIA patterns behind the shadcn/ui DropdownMenu, Tabs
// and Command components, without a framework. DOM is built without innerHTML.
(function () {
  const isVisible = (/** @type {Element} */ el) => el.getClientRects().length > 0;

  /**
   * Arrow / Home / End navigation inside a toolbar, tab list or radio group.
   * With `selectedAttr` the group becomes a single tab stop on its selected item.
   * @param {HTMLElement} container
   * @param {string} selector
   * @param {{ selectedAttr?: string, activate?: boolean }} [opts] `activate` clicks the item it moves to
   */
  function arrowNav(container, selector, opts = {}) {
    const all = () => /** @type {HTMLElement[]} */ (Array.from(container.querySelectorAll(selector)));

    const sync = () => {
      if (!opts.selectedAttr) {
        return;
      }
      const items = all();
      const current = items.find((el) => el.getAttribute(/** @type {string} */ (opts.selectedAttr)) === 'true') || items[0];
      items.forEach((el) => {
        el.tabIndex = el === current ? 0 : -1;
      });
    };

    container.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const items = all().filter((el) => isVisible(el) && !(/** @type {HTMLButtonElement} */ (el).disabled));
      const idx = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (idx < 0) {
        return;
      }
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      if (next < 0) {
        return;
      }
      e.preventDefault();
      items[next].focus();
      if (opts.activate) {
        items[next].click();
      }
    });
    sync();
    return { sync };
  }

  /** @type {Set<{ close: (restoreFocus?: boolean) => void }>} */
  const openMenus = new Set();

  /**
   * Anchored dropdown menu. Items are `[role^="menuitem"]` buttons inside `menu`.
   * @param {HTMLElement} trigger
   * @param {HTMLElement} menu
   * @param {{ onOpen?: () => void }} [opts]
   */
  function dropdown(trigger, menu, opts = {}) {
    const items = () =>
      /** @type {HTMLButtonElement[]} */ (Array.from(menu.querySelectorAll('[role^="menuitem"]'))).filter((el) => !el.disabled);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');

    const api = {
      isOpen: () => !menu.hidden,
      /** @param {boolean} [focusItem] */
      open(focusItem = false) {
        openMenus.forEach((other) => other.close());
        opts.onOpen?.();
        menu.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        const r = trigger.getBoundingClientRect();
        menu.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - menu.offsetWidth - 6))}px`;
        menu.style.top = `${r.bottom + 6}px`;
        openMenus.add(api);
        if (focusItem) {
          const list = items();
          (list.find((el) => el.getAttribute('aria-checked') === 'true') || list[0])?.focus();
        }
      },
      /** @param {boolean} [restoreFocus] */
      close(restoreFocus = false) {
        if (menu.hidden) {
          return;
        }
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        openMenus.delete(api);
        if (restoreFocus) {
          trigger.focus();
        }
      },
    };

    trigger.addEventListener('click', (e) => {
      if (menu.hidden) {
        // `detail` is 0 for keyboard-initiated clicks: move focus into the menu for those.
        api.open(e.detail === 0);
      } else {
        api.close();
      }
    });
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        api.open(true);
      }
    });
    menu.addEventListener('keydown', (e) => {
      const list = items();
      const idx = list.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
      let next = -1;
      if (e.key === 'ArrowDown') next = (idx + 1) % list.length;
      else if (e.key === 'ArrowUp') next = (idx - 1 + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      else if (e.key === 'Tab') {
        api.close();
        return;
      }
      if (next >= 0) {
        e.preventDefault();
        list[next]?.focus();
      }
    });
    menu.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('[role^="menuitem"]')) {
        // Return focus to the trigger only when the menu was driven from the keyboard.
        api.close(e.detail === 0);
      }
    });
    window.addEventListener('pointerdown', (e) => {
      if (!menu.hidden && e.target instanceof Node && !menu.contains(e.target) && !trigger.contains(e.target)) {
        api.close();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden && !e.defaultPrevented) {
        e.preventDefault();
        api.close(true);
      }
    });
    window.addEventListener('resize', () => api.close());
    return api;
  }

  /**
   * @typedef {{ label: string, group: string, run: () => void, keys?: string[], keywords?: string, iconFrom?: Element | null, checked?: boolean }} PaletteItem
   * @typedef {{ placeholder: string, empty: string, title: string }} PaletteText
   */

  /**
   * Searchable command dialog. Groups keep the order in which `getItems` lists them.
   * @param {{ getItems: () => PaletteItem[], getText: () => PaletteText, maxPerGroup?: number }} opts
   */
  function commandPalette(opts) {
    const make = (/** @type {string} */ tag, /** @type {string} */ className, /** @type {Record<string, string>} */ attrs = {}) => {
      const el = document.createElement(tag);
      el.className = className;
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v);
      }
      return el;
    };
    const overlay = make('div', 'dg-command-overlay');
    overlay.hidden = true;
    const dialog = make('div', 'dg-command', { role: 'dialog', 'aria-modal': 'true' });
    const input = /** @type {HTMLInputElement} */ (
      make('input', 'dg-command-input', {
        type: 'text',
        role: 'combobox',
        'aria-expanded': 'true',
        'aria-autocomplete': 'list',
        'aria-controls': 'dgCommandList',
        autocomplete: 'off',
        spellcheck: 'false',
      })
    );
    const list = make('div', 'dg-command-list', { id: 'dgCommandList', role: 'listbox' });
    dialog.append(input, list);
    overlay.append(dialog);
    document.body.append(overlay);

    /** @type {PaletteItem[]} */
    let items = [];
    /** @type {{ item: PaletteItem, el: HTMLElement }[]} */
    let options = [];
    let active = 0;
    /** @type {HTMLElement | null} */
    let previousFocus = null;

    /** @param {number} next @param {boolean} [scroll] */
    function setActive(next, scroll = true) {
      options[active]?.el.setAttribute('aria-selected', 'false');
      active = next;
      const option = options[active];
      if (!option) {
        input.removeAttribute('aria-activedescendant');
        return;
      }
      option.el.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.el.id);
      if (scroll) {
        option.el.scrollIntoView({ block: 'nearest' });
      }
    }

    function render() {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      /** @type {Map<string, PaletteItem[]>} */
      const groups = new Map();
      for (const item of items) {
        const haystack = `${item.label} ${item.keywords || ''}`.toLowerCase();
        if (words.every((w) => haystack.includes(w))) {
          const bucket = groups.get(item.group) || [];
          bucket.push(item);
          groups.set(item.group, bucket);
        }
      }
      options = [];
      list.replaceChildren();
      let g = 0;
      for (const [name, bucket] of groups) {
        const headingId = `dgCommandGroup${g++}`;
        const section = make('div', 'dg-command-group', { role: 'group', 'aria-labelledby': headingId });
        const heading = make('div', 'dg-command-heading', { id: headingId });
        heading.textContent = name;
        section.append(heading);
        for (const item of bucket.slice(0, opts.maxPerGroup || 60)) {
          const index = options.length;
          const el = make('div', 'dg-command-item', { id: `dgCommandItem${index}`, role: 'option', 'aria-selected': 'false' });
          const svg = item.iconFrom?.cloneNode(true);
          if (svg) {
            el.append(svg);
          }
          const text = make('span', 'dg-command-label');
          text.textContent = item.label;
          el.append(text);
          if (item.checked) {
            el.append(make('span', 'dg-command-check'));
          }
          for (const key of item.keys || []) {
            const kbd = make('kbd', 'dg-kbd');
            kbd.textContent = key;
            el.append(kbd);
          }
          el.addEventListener('pointermove', () => {
            if (active !== index) {
              setActive(index, false);
            }
          });
          el.addEventListener('click', () => run(index));
          section.append(el);
          options.push({ item, el });
        }
        list.append(section);
      }
      if (options.length === 0) {
        const empty = make('div', 'dg-command-empty', { role: 'status' });
        empty.textContent = opts.getText().empty;
        list.append(empty);
      }
      active = 0;
      setActive(0);
      list.scrollTop = 0;
    }

    /** @param {number} index */
    function run(index) {
      const option = options[index];
      if (option) {
        close();
        option.item.run();
      }
    }

    function open() {
      if (!overlay.hidden) {
        return;
      }
      openMenus.forEach((menu) => menu.close());
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const text = opts.getText();
      dialog.setAttribute('aria-label', text.title);
      list.setAttribute('aria-label', text.title);
      input.setAttribute('aria-label', text.placeholder);
      input.placeholder = text.placeholder;
      input.value = '';
      items = opts.getItems();
      overlay.hidden = false;
      render();
      input.focus();
    }

    function close() {
      if (overlay.hidden) {
        return;
      }
      overlay.hidden = true;
      previousFocus?.focus();
      previousFocus = null;
    }

    input.addEventListener('input', render);
    overlay.addEventListener('pointerdown', (e) => {
      if (e.target === overlay) {
        close();
      } else if (e.target !== input) {
        // Keep focus (and the active option) in the search field.
        e.preventDefault();
      }
    });
    overlay.addEventListener('keydown', (e) => {
      // Enter / arrows that belong to an IME composition must not run a command.
      if (e.isComposing) {
        return;
      }
      const count = options.length;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab') {
        e.preventDefault();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        run(active);
      } else if (count > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
      }
      e.stopPropagation();
    });

    return { open, close, isOpen: () => !overlay.hidden };
  }

  // @ts-ignore attach to window for webviews
  window.DrawNextUi = { arrowNav, dropdown, commandPalette };
})();
