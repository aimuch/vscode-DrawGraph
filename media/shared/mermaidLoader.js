// @ts-check
// Loads Mermaid on first use, so a page that shows a kept result or no Mermaid diagram skips it.
(function () {
  const self = /** @type {HTMLScriptElement} */ (document.currentScript);
  const url = new URL('../vendor/mermaid.js', self.src).toString();
  /** @type {Promise<any> | null} */
  let loading = null;

  // @ts-ignore attach to window for the webview scripts
  window.DrawNextMermaid = {
    /** @returns {Promise<any>} the Mermaid API */
    load() {
      loading ??= import(url).then(
        (module) => module.default,
        (err) => {
          loading = null;
          throw err;
        },
      );
      return loading;
    },
  };
})();
