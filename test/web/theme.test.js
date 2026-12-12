import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';

import { PUBLIC_DIR } from '../../src/infrastructure/web/createWebApp.js';
import { CONTENT_SECURITY_POLICY } from '../../src/infrastructure/web/middleware/securityHeaders.js';

const SCRIPT = await readFile(join(PUBLIC_DIR, 'js', 'theme.js'), 'utf8');

/** Minimal browser double: just what theme.js touches. */
function runThemeScript({ stored = null, systemDark = false, storageBlocked = false } = {}) {
  const listeners = { window: {}, document: {}, media: [] };
  const attributes = {};
  const store = new Map(stored ? [['retreat-manager.theme', stored]] : []);
  const choices = ['light', 'dark', 'system'].map((mode) => {
    const attrs = {};
    const handlers = {};
    return { dataset: { themeChoice: mode }, attrs, setAttribute: (k, v) => { attrs[k] = v; }, addEventListener: (type, fn) => { handlers[type] = fn; }, click: () => handlers.click() };
  });
  const toggle = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const icon = { textContent: '' };
  const label = { textContent: '' };
  const meta = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const media = { matches: systemDark, addEventListener: (_t, fn) => listeners.media.push(fn) };
  const all = { '[data-theme-choice]': choices, '[data-theme-toggle]': [toggle], '[data-theme-icon]': [icon], '[data-theme-label]': [label] };
  const window = {
    matchMedia: () => media,
    localStorage: storageBlocked
      ? { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }
      : { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    addEventListener: (type, fn) => { listeners.window[type] = fn; },
  };
  const document = {
    documentElement: { setAttribute: (k, v) => { attributes[k] = v; } },
    querySelector: () => meta,
    querySelectorAll: (selector) => all[selector] ?? [],
    addEventListener: (type, fn) => { listeners.document[type] = fn; },
  };
  vm.runInNewContext(SCRIPT, { window, document });
  return { attributes, store, choices, toggle, icon, label, meta, media, listeners };
}

describe('appearance (theme.js)', () => {
  it('defaults to system and follows the device', () => {
    assert.equal(runThemeScript({ systemDark: false }).attributes['data-bs-theme'], 'light');
    const dark = runThemeScript({ systemDark: true });
    assert.equal(dark.attributes['data-bs-theme'], 'dark');
    assert.equal(dark.attributes['data-theme-mode'], 'system');
  });

  it('applies a stored choice, ignoring the device, and falls back to system when the value is unknown', () => {
    assert.equal(runThemeScript({ stored: 'light', systemDark: true }).attributes['data-bs-theme'], 'light');
    assert.equal(runThemeScript({ stored: 'dark', systemDark: false }).attributes['data-bs-theme'], 'dark');
    const junk = runThemeScript({ stored: 'purple', systemDark: true });
    assert.equal(junk.attributes['data-theme-mode'], 'system');
    assert.equal(junk.attributes['data-bs-theme'], 'dark');
  });

  it('switches mode on click, remembers it and marks the chosen option', () => {
    const page = runThemeScript({ systemDark: false });
    page.listeners.document.DOMContentLoaded();
    page.choices[1].click();
    assert.equal(page.attributes['data-bs-theme'], 'dark');
    assert.equal(page.store.get('retreat-manager.theme'), 'dark');
    assert.deepEqual(page.choices.map((c) => c.attrs['aria-checked']), ['false', 'true', 'false']);
    assert.equal(page.label.textContent, 'Oscuro');
    assert.equal(page.toggle.attrs['aria-label'], 'Apariencia: Oscuro');
    assert.equal(page.meta.attrs.content, '#181c24');
  });

  it('reacts live to device changes only in system mode', () => {
    const system = runThemeScript({ systemDark: false });
    system.media.matches = true;
    system.listeners.media.forEach((fn) => fn());
    assert.equal(system.attributes['data-bs-theme'], 'dark');

    const fixed = runThemeScript({ stored: 'light', systemDark: false });
    fixed.media.matches = true;
    fixed.listeners.media.forEach((fn) => fn());
    assert.equal(fixed.attributes['data-bs-theme'], 'light');
  });

  it('prints in light and restores the theme afterwards', () => {
    const page = runThemeScript({ stored: 'dark' });
    page.listeners.window.beforeprint();
    assert.equal(page.attributes['data-bs-theme'], 'light');
    page.listeners.window.afterprint();
    assert.equal(page.attributes['data-bs-theme'], 'dark');
  });

  it('still works when storage is blocked', () => {
    const page = runThemeScript({ storageBlocked: true, systemDark: true });
    assert.equal(page.attributes['data-bs-theme'], 'dark');
    page.listeners.document.DOMContentLoaded();
    page.choices[0].click();
    assert.equal(page.attributes['data-bs-theme'], 'light');
  });
});

describe('appearance wiring', () => {
  it('index and login load theme.js synchronously in <head>, before the stylesheets', async () => {
    for (const file of ['index.html', 'login.html']) {
      const html = await readFile(join(PUBLIC_DIR, file), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      const tag = head.match(/<script src="\/js\/theme\.js"([^>]*)>/);
      assert.ok(tag, `${file} does not load theme.js`);
      assert.doesNotMatch(tag[1], /defer|async|module/, `${file} must load it synchronously`);
      assert.ok(head.indexOf('/js/theme.js') < head.indexOf('bootstrap.min.css'), `${file} loads it after the stylesheets`);
    }
  });

  it('is allowed by the CSP (script-src self, no inline) and the print view never loads it', async () => {
    assert.match(CONTENT_SECURITY_POLICY, /script-src 'self'(;|$)/);
    assert.equal(CONTENT_SECURITY_POLICY.includes('unsafe-inline'), false);
    const printPage = await readFile(join(PUBLIC_DIR, '..', '..', 'rendering', 'packetStyles.js'), 'utf8');
    assert.match(printPage, /color-scheme: light/);
  });

  it('offers the three modes in the menu, with system selected by default', async () => {
    const html = await readFile(join(PUBLIC_DIR, 'index.html'), 'utf8');
    const choices = [...html.matchAll(/data-theme-choice="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(choices, ['light', 'dark', 'system']);
    assert.match(html, /data-theme-choice="system"/);
    assert.match(html, /aria-checked="true" data-theme-choice="system"/);
  });

  it('defines dark values for every --ui-* token', async () => {
    const css = await readFile(join(PUBLIC_DIR, 'css', 'app.css'), 'utf8');
    const tokens = (block) => new Set([...block.matchAll(/--ui-([\w-]+):/g)].map((m) => m[1]));
    const light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('[data-bs-theme="dark"] {')));
    const dark = tokens(css.slice(css.indexOf('[data-bs-theme="dark"] {'), css.indexOf('/* The hidden attribute')));
    const missing = [...light].filter((t) => !dark.has(t) && !['radius', 'radius-sm', 'ease'].includes(t));
    assert.deepEqual(missing, []);
  });
});
