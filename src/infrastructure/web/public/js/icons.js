/**
 * Button icons. Inline SVG (no icon font, no dependency, CSP-friendly) drawn with `currentColor`,
 * so they follow the button colour in light and dark mode.
 *
 * Usage: add `data-icon="name"` to any button or link (static HTML or built with `h()`); the icon
 * is put in front of its text, also when the text is replaced later (confirmation dialog).
 * Action types (see css "Button types"): primary → btn-primary, secondary → btn-outline-secondary,
 * cancel → btn-outline-secondary btn-cancel, delete → btn-outline-danger / btn-danger.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Path data of each icon, on a 24×24 grid (stroke only). */
export const ICONS = Object.freeze({
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.6 5.6l12.8 12.8',
  check: 'M20 6 9 17l-5-5',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  external: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  id: 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5 16a3 3 0 0 1 6 0M14 9h5M14 13h5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  lock: 'M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4',
  login: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  mail: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM22 7l-10 6L2 7',
  pencil: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
  play: 'M6 4v16l14-8Z',
  plus: 'M12 5v14M5 12h14',
  printer: 'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6Z',
  refresh: 'M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2ZM17 21v-8H7v8M7 3v5h8',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  undo: 'M3 7v6h6M3 13a9 9 0 1 0 3-7',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  'user-check': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM16 11l2 2 4-4',
  'user-plus': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM19 8v6M16 11h6',
  'user-x': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 8l5 5M22 8l-5 5',
  warning: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  x: 'M18 6 6 18M6 6l12 12',
});

/**
 * @param {string} name  A key of ICONS.
 * @returns {SVGSVGElement}
 */
export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[/** @type {keyof typeof ICONS} */ (name)] ?? '');
  svg.append(path);
  return svg;
}

/** @param {Element} element */
function decorate(element) {
  const name = /** @type {HTMLElement} */ (element).dataset?.icon;
  if (!name || !(name in ICONS)) return;
  const current = element.querySelector(':scope > svg.icon');
  if (current) {
    if (current.getAttribute('data-name') === name) return;
    current.remove();
  }
  const svg = icon(name);
  svg.setAttribute('data-name', name);
  element.prepend(svg);
}

/** @param {Node} root */
function decorateTree(root) {
  if (!(root instanceof Element)) return;
  decorate(root);
  for (const element of root.querySelectorAll('[data-icon]')) decorate(element);
}

/**
 * Decorates every `[data-icon]` on the page and keeps doing it for what is rendered later.
 */
export function initIcons() {
  decorateTree(document.documentElement);
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') decorate(/** @type {Element} */ (mutation.target));
      else {
        decorate(/** @type {Element} */ (mutation.target)); // text replaced: the icon went with it
        for (const node of mutation.addedNodes) decorateTree(node);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-icon'] });
}
