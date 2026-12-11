// Applies a saved light/dark choice before the first paint, so the page doesn't flash the wrong
// theme. A separate blocking file because the security policy bans inline scripts (ADR 0013).
// Served as is, not bundled: keep it tiny. theme-init.test.ts checks it against settings.ts.
/* global document, localStorage */
(() => {
  try {
    const saved = JSON.parse(localStorage.getItem('makepretty:settings'));
    const theme = saved.v === 1 && Object.hasOwn(saved, 'theme') ? saved.theme : '';
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch {
    // Nothing saved, or storage is blocked: follow the system setting.
  }
})();
