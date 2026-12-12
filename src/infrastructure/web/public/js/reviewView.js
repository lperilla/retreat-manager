/**
 * "Por revisar": a compact list of letters, each with one line of actions (suggested
 * participants as one-click buttons, "Asignar…" and "Dejar sin asignar"). Below, the
 * letters left "Sin asignar" (still assignable) and those of withdrawn participants.
 */
import { api } from './api.js';
import { openAssignModal } from './assignModal.js';
import { $, enableTooltips, h, replaceChildren, withBusy } from './dom.js';
import { lettersLabel } from './format.js';
import { letterCard, letterToggleAllButtons } from './letterCard.js';
import { SIGNAL_LABELS } from './labels.js';
import { askSenderButton } from './senderRequest.js';
import { emit } from './state.js';
import { toast, toastError } from './ui.js';

/**
 * @param {() => Promise<unknown>} action
 * @param {string} message
 * @param {HTMLButtonElement} button
 */
async function act(action, message, button) {
  await withBusy(button, async () => {
    try {
      await action();
      toast(message);
      emit('data-changed');
    } catch (error) {
      toastError(error);
    }
  });
}

/**
 * "Para: Pablo · Crear participante" when the letter names someone who is not registered.
 * @param {any} letter
 */
function detectedRecipient(letter) {
  const detected = letter.detectedRecipient;
  if (!detected) return null;
  return h(
    'span',
    { class: 'letter-actions-label' },
    'Para ',
    h('strong', { class: 'text-body', text: detected.name }),
    detected.canCreate
      ? h('button', {
          type: 'button',
          class: 'btn btn-sm btn-outline-primary py-0',
          'data-icon': 'user-plus',
          text: 'Crear participante',
          title: `Dar de alta a «${detected.name}» y asignarle la carta`,
          onClick: () => openAssignModal(letter, () => emit('data-changed'), { newParticipantName: detected.name }),
        })
      : null,
  );
}

/**
 * One compact line: who it seems to be for, suggested participants (one click), "Asignar…"
 * and "Dejar sin asignar".
 * @param {any} letter
 */
function reviewActions(letter) {
  const suggestions = letter.assignment.suggestions.slice(0, 5).map((/** @type {any} */ suggestion) =>
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-primary',
      'data-icon': 'check',
      'data-bs-toggle': 'tooltip',
      'data-bs-title': suggestion.matchedText
        ? `Asignar a ${suggestion.displayName} · ${SIGNAL_LABELS[suggestion.signal] ?? ''}: «${suggestion.matchedText}»`
        : `Asignar a ${suggestion.displayName}`,
      text: suggestion.displayName,
      onClick: (/** @type {Event} */ event) =>
        void act(
          () => api.assign(letter.messageId, [suggestion.id]),
          `Carta asignada a ${suggestion.displayName}.`,
          /** @type {HTMLButtonElement} */ (event.currentTarget),
        ),
    }),
  );
  return [
    detectedRecipient(letter),
    suggestions.length > 0 ? [h('span', { class: 'letter-actions-label', text: 'Asignar a' }), suggestions] : null,
    // No match at all: ask the sender who the letter is for.
    suggestions.length === 0 ? askSenderButton(letter) : null,
    h('span', { class: 'spacer' }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-primary',
      'data-icon': 'user-check',
      text: 'Asignar…',
      onClick: () => openAssignModal(letter, () => emit('data-changed')),
    }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-secondary',
      'data-icon': 'ban',
      text: 'No es una carta',
      title: 'Etiquetarlo en Gmail como «no es una carta» y sacarlo de la bandeja de entrada',
      onClick: (/** @type {Event} */ event) =>
        void act(() => api.markNotLetter([letter.messageId]), 'Marcado como «No es una carta».', /** @type {HTMLButtonElement} */ (event.currentTarget)),
    }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-secondary',
      'data-icon': 'user-x',
      text: 'Dejar sin asignar',
      onClick: (/** @type {Event} */ event) =>
        void act(() => api.unassign(letter.messageId), 'La carta queda sin asignar.', /** @type {HTMLButtonElement} */ (event.currentTarget)),
    }),
  ];
}

/**
 * @param {any} letter
 */
function unassignedActions(letter) {
  return [
    detectedRecipient(letter),
    askSenderButton(letter),
    h('span', { class: 'spacer' }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-primary',
      'data-icon': 'user-check',
      text: 'Asignar…',
      onClick: () => openAssignModal(letter, () => emit('data-changed')),
    }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-secondary',
      'data-icon': 'ban',
      text: 'No es una carta',
      title: 'Etiquetarlo en Gmail como «no es una carta» y sacarlo de la bandeja de entrada',
      onClick: (/** @type {Event} */ event) =>
        void act(() => api.markNotLetter([letter.messageId]), 'Marcado como «No es una carta».', /** @type {HTMLButtonElement} */ (event.currentTarget)),
    }),
    h('button', {
      type: 'button',
      class: 'btn btn-sm btn-outline-secondary',
      'data-icon': 'undo',
      text: 'Volver a automático',
      onClick: (/** @type {Event} */ event) =>
        void act(
          () => api.resetAssignment(letter.messageId),
          'La carta vuelve a la asignación automática.',
          /** @type {HTMLButtonElement} */ (event.currentTarget),
        ),
    }),
  ];
}

/**
 * @param {{ total: number, letters: any[] } | undefined} unassigned
 */
function renderUnassigned(unassigned) {
  const section = $('#unassigned-section');
  const total = unassigned?.total ?? 0;
  section.hidden = total === 0;
  $('#unassigned-count').textContent = total === 0 ? '' : lettersLabel(total);
  replaceChildren(
    $('#unassigned-list'),
    (unassigned?.letters ?? []).map((/** @type {any} */ letter) => letterCard(letter, { actions: unassignedActions(letter), showStatus: false })),
  );
}

/**
 * @param {{ total: number, letters: any[] } | undefined} withdrawn
 */
function renderWithdrawn(withdrawn) {
  const total = withdrawn?.total ?? 0;
  $('#withdrawn-section').hidden = total === 0;
  $('#withdrawn-count').textContent = total === 0 ? '' : lettersLabel(total);
  replaceChildren(
    $('#withdrawn-list'),
    (withdrawn?.letters ?? []).map((/** @type {any} */ letter) =>
      letterCard(letter, {
        showRecipients: true,
        actionsWhenOpen: true,
        actions: [h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', 'data-icon': 'user-check', text: 'Reasignar…', onClick: () => openAssignModal(letter, () => emit('data-changed')) })],
      }),
    ),
  );
}

/**
 * @param {{ total: number, letters: any[] } | undefined} autoReplies
 */
function renderAutoReplies(autoReplies) {
  const total = autoReplies?.total ?? 0;
  $('#autoreply-section').hidden = total === 0;
  $('#autoreply-count').textContent = total === 0 ? '' : lettersLabel(total);
  replaceChildren($('#autoreply-list'), (autoReplies?.letters ?? []).map((/** @type {any} */ letter) => letterCard(letter, { showStatus: false })));
}

/**
 * @param {{ total: number, letters: any[] } | undefined} notLetters
 */
function renderNotLetters(notLetters) {
  const total = notLetters?.total ?? 0;
  $('#notletter-section').hidden = total === 0;
  $('#notletter-count').textContent = total === 0 ? '' : lettersLabel(total);
  replaceChildren(
    $('#notletter-list'),
    (notLetters?.letters ?? []).map((/** @type {any} */ letter) =>
      letterCard(letter, {
        showStatus: false,
        actionsWhenOpen: true,
        actions: [
          h('button', {
            type: 'button',
            class: 'btn btn-sm btn-outline-primary',
            'data-icon': 'undo',
            text: 'Sí es una carta',
            title: 'Deshacer: vuelve a la bandeja de entrada y se le quita la etiqueta',
            onClick: (/** @type {Event} */ event) =>
              void act(() => api.markIsLetter([letter.messageId]), 'Vuelve a contar como carta.', /** @type {HTMLButtonElement} */ (event.currentTarget)),
          }),
        ],
      }),
    ),
  );
}

export async function loadReview() {
  const queue = await api.reviewQueue();
  $('#review-count').textContent = queue.total === 0 ? '' : lettersLabel(queue.total);
  $('#nav-review-count').textContent = String(queue.total);
  $('#tab-review-count').textContent = String(queue.total);
  const list = $('#review-list');
  renderUnassigned(queue.unassigned);
  renderWithdrawn(queue.withdrawn);
  renderAutoReplies(queue.autoReplies);
  renderNotLetters(queue.notLetters);
  replaceChildren(
    $('#review-toggle-all'),
    queue.total + (queue.unassigned?.total ?? 0) > 1 ? letterToggleAllButtons(() => $('#view-review')) : null,
  );
  if (queue.total === 0) {
    replaceChildren(list, h('p', { class: 'letter-list-empty', role: 'status', text: 'No hay cartas pendientes de revisar. ✓' }));
    return;
  }
  replaceChildren(
    list,
    queue.letters.map((/** @type {any} */ letter) => letterCard(letter, { actions: reviewActions(letter), showStatus: false })),
  );
  enableTooltips(list);
}
