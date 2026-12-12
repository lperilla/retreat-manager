/**
 * "− 2 +": handwritten letters handed over in person, counted without registering each one.
 * Every click saves the new total (never below 0 or above the server limit) and refreshes the screen.
 */
import { api } from './api.js';
import { h, withBusy } from './dom.js';
import { emit } from './state.js';
import { toastError } from './ui.js';

/** Most handwritten letters the server accepts for one participant. */
const MAX_HANDWRITTEN = 999;

/**
 * @param {{ id: string, displayName: string, count: number }} participant
 */
export function handwrittenControl({ id, displayName, count }) {
  /** @param {number} delta @param {string} label @param {string} text */
  const stepButton = (delta, label, text) => {
    const next = count + delta;
    const button = /** @type {HTMLButtonElement} */ (
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary counter-step', 'aria-label': `${label} a ${displayName}`, title: label, text, disabled: next < 0 || next > MAX_HANDWRITTEN })
    );
    button.addEventListener('click', () =>
      void withBusy(button, async () => {
        try {
          await api.setHandwrittenLetters(id, next);
          emit('data-changed');
        } catch (error) {
          toastError(error);
        }
      }),
    );
    return button;
  };
  return h(
    'div',
    { class: 'counter-control', role: 'group', 'aria-label': `Cartas manuscritas de ${displayName}` },
    stepButton(-1, 'Quitar una carta manuscrita', '−'),
    h('output', { class: 'counter-value', 'aria-live': 'polite', text: String(count) }),
    stepButton(1, 'Añadir una carta manuscrita', '+'),
  );
}
