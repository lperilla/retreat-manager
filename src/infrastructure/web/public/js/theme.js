/*
 * Appearance (light / dark / system): the only place that knows about themes.
 *
 * Classic script loaded synchronously in <head> (before the stylesheets paint), so the right
 * theme is on <html> before the first frame. The CSP forbids inline scripts, hence a file.
 * The choice is stored per device in localStorage; "system" follows prefers-color-scheme live.
 * Bootstrap reads `data-bs-theme`; the --ui-* tokens in css/app.css are overridden under it.
 * The print view (/print, packet.css) does not load this script and always prints in light.
 */
(() => {
  const STORAGE_KEY = 'retreat-manager.theme';
  const DEFAULT_MODE = 'system';
  const MODES = {
    light: { icon: '☀️', label: 'Claro' },
    dark: { icon: '🌙', label: 'Oscuro' },
    system: { icon: '💻', label: 'Sistema' },
  };
  /** Browser UI color (mobile address bar, installed window) per resolved theme: matches --ui-surface. */
  const BROWSER_COLORS = { light: '#334155', dark: '#181c24' };

  const root = document.documentElement;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  /** @returns {keyof typeof MODES} */
  function readStoredMode() {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      return stored && Object.hasOwn(MODES, stored) ? stored : DEFAULT_MODE;
    } catch {
      return DEFAULT_MODE; // storage blocked: the default still works, it just is not remembered
    }
  }

  /** @param {string} chosen */
  function resolve(chosen) {
    if (chosen === 'system') return systemDark.matches ? 'dark' : 'light';
    return chosen;
  }

  /** Chosen mode of this page; kept in memory so it holds even when storage is blocked. */
  let mode = readStoredMode();

  /** Paints the theme and refreshes every selector on the page. */
  function apply() {
    const theme = resolve(mode);
    root.setAttribute('data-bs-theme', theme);
    root.setAttribute('data-theme-mode', mode);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BROWSER_COLORS[theme]);
    for (const icon of document.querySelectorAll('[data-theme-icon]')) icon.textContent = MODES[mode].icon;
    for (const label of document.querySelectorAll('[data-theme-label]')) label.textContent = MODES[mode].label;
    for (const toggle of document.querySelectorAll('[data-theme-toggle]')) {
      toggle.setAttribute('aria-label', `Apariencia: ${MODES[mode].label}`);
      toggle.setAttribute('title', `Apariencia: ${MODES[mode].label}`);
    }
    for (const choice of document.querySelectorAll('[data-theme-choice]')) {
      choice.setAttribute('aria-checked', String(choice.dataset.themeChoice === mode));
    }
  }

  /** @param {string} mode */
  function setMode(next) {
    if (!Object.hasOwn(MODES, next)) return;
    mode = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Not remembered, but it still applies to this session.
    }
    apply();
  }

  apply();
  systemDark.addEventListener('change', apply);
  // Paper is always light, whatever the screen shows.
  window.addEventListener('beforeprint', () => root.setAttribute('data-bs-theme', 'light'));
  window.addEventListener('afterprint', apply);
  // Another tab or window of the same device changed it.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    mode = readStoredMode();
    apply();
  });
  document.addEventListener('DOMContentLoaded', () => {
    for (const choice of document.querySelectorAll('[data-theme-choice]')) {
      choice.addEventListener('click', () => setMode(choice.dataset.themeChoice));
    }
    apply();
  });
})();
