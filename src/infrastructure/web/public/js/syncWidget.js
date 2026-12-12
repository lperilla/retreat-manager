/**
 * Header sync widget: last search, state, "Buscar cartas nuevas" (incremental) and, under
 * "Más opciones", "Volver a leer todo el buzón" (full sync, with confirmation). Polls every 2 s while a sync runs and, so that
 * automatic searches (SYNC_INTERVAL_MINUTES) show up too, every 30 s while idle and when the tab becomes visible again.
 */
import { api, ApiError } from './api.js';
import { $, h } from './dom.js';
import { formatDateTime, syncResultSummary } from './format.js';
import { emit, state } from './state.js';
import { confirmDialog, toast, toastError } from './ui.js';

const POLL_MS = 2000;
const IDLE_POLL_MS = 30_000;

/** @type {ReturnType<typeof setInterval> | null} */
let pollTimer = null;
/** @type {ReturnType<typeof setInterval> | null} */
let clockTimer = null;
/** @type {ReturnType<typeof setInterval> | null} */
let idleTimer = null;
let cooldownUntil = 0;
let wasRunning = false;
/** Whether a status was received yet, and the last attempt it reported (to notice searches started elsewhere). */
let statusSeen = false;
/** @type {string | null} */
let knownAttemptAt = null;

function render() {
  const status = state.sync;
  const last = $('#sync-last');
  const badge = $('#sync-state');
  const now = /** @type {HTMLButtonElement} */ ($('#sync-now'));
  const full = /** @type {HTMLButtonElement} */ ($('#sync-full'));
  const menu = /** @type {HTMLButtonElement} */ ($('#sync-menu'));

  if (!status) {
    last.textContent = 'Última búsqueda: —';
    badge.className = 'badge text-bg-secondary';
    badge.textContent = 'Sin datos';
    now.disabled = true;
    full.disabled = true;
    menu.disabled = state.info?.setupRequired ?? true;
    return;
  }

  const lastRun = status.lastAttemptAt ?? status.lastSuccessAt;
  last.textContent = `Última búsqueda: ${lastRun ? formatDateTime(lastRun) : 'nunca'}`;
  last.title = lastRun ? new Date(lastRun).toLocaleString('es-ES') : '';
  if (status.running) {
    badge.className = 'badge text-bg-info';
    badge.textContent = 'Buscando…';
  } else if (status.lastSyncFailed) {
    badge.className = 'badge text-bg-danger';
    badge.textContent = 'Con error';
  } else if (status.lastSuccessAt) {
    badge.className = 'badge text-bg-success';
    badge.textContent = 'Al día';
  } else {
    badge.className = 'badge text-bg-secondary';
    badge.textContent = 'Sin buscar';
  }

  const cooldown = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  const blocked = status.running || cooldown > 0;
  now.disabled = blocked;
  full.disabled = blocked;
  menu.disabled = false;
  now.textContent = status.running ? 'Buscando…' : cooldown > 0 ? `Buscar cartas nuevas (${cooldown} s)` : 'Buscar cartas nuevas';

  const warning = $('#sync-warning');
  warning.hidden = !status.lastSyncFailed;
  $('#sync-warning-detail').textContent = status.lastSyncFailed && status.lastError ? `Detalle: ${status.lastError}` : '';
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => void refreshSyncStatus(), POLL_MS);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

/**
 * @param {any} status
 */
function onFinished(status) {
  if (status.lastSyncFailed) {
    toast(`La sincronización ha fallado. ${status.lastError ?? ''}`.trim(), 'danger');
  } else if (status.lastResult) {
    toast(syncResultSummary(status.lastResult), status.lastResult.added > 0 ? 'success' : 'info');
  }
  emit('data-changed');
}

/**
 * @param {{ quiet?: boolean }} [options]  quiet: background refresh, errors are not shown.
 */
export async function refreshSyncStatus({ quiet = false } = {}) {
  try {
    const status = await api.syncStatus();
    // A search that started and finished between two refreshes (the automatic one): its letters are new data.
    const ranElsewhere = statusSeen && !wasRunning && !status.running && status.lastAttemptAt !== knownAttemptAt;
    statusSeen = true;
    knownAttemptAt = status.lastAttemptAt ?? null;
    state.sync = status;
    cooldownUntil = Math.max(cooldownUntil, Date.now() + status.cooldownRemainingSeconds * 1000);
    if (status.running) {
      startPolling();
    } else {
      stopPolling();
      if (wasRunning) onFinished(status);
      else if (ranElsewhere) emit('data-changed');
    }
    wasRunning = status.running;
    render();
    emit('sync-status', status);
  } catch (error) {
    stopPolling();
    if (!quiet && !(error instanceof ApiError && error.code === 'MAIL_SOURCE_NOT_CONFIGURED')) toastError(error);
  }
}

/**
 * @param {'incremental' | 'full'} mode
 * @param {{ refreshStored?: boolean }} [options]
 */
async function startSync(mode, options) {
  try {
    await api.startSync(mode, options);
    wasRunning = true;
    state.sync = { ...(state.sync ?? {}), running: true };
    render();
    startPolling();
  } catch (error) {
    if (error instanceof ApiError && error.retryAfterSeconds) {
      cooldownUntil = Date.now() + error.retryAfterSeconds * 1000;
      render();
    }
    if (error instanceof ApiError && error.code === 'SYNC_IN_PROGRESS') startPolling();
    toastError(error);
  }
}

export function initSyncWidget() {
  $('#sync-now').addEventListener('click', () => void startSync('incremental'));
  // Narrow screens (tablets in portrait): the same action lives in "Más opciones".
  $('#sync-now-menu').addEventListener('click', () => void startSync('incremental'));
  $('#sync-full').addEventListener('click', async () => {
    const refresh = h('input', { class: 'form-check-input', type: 'checkbox', id: 'sync-refresh-stored' });
    const accepted = await confirmDialog({
      title: 'Volver a leer todo el buzón',
      body: h(
        'div',
        {},
        h('p', { text: 'Se revisa todo el buzón según el filtro configurado: se descargan las cartas que aún no están guardadas y se marcan como borradas las que ya no están en Gmail. Las cartas ya guardadas no se descargan de nuevo. Úsalo si algo no cuadra.' }),
        h('p', { text: 'No se pierden las asignaciones manuales, el estado de impresión ni las marcas de «vista».' }),
        h(
          'div',
          { class: 'form-check mb-0' },
          refresh,
          h('label', { class: 'form-check-label', for: 'sync-refresh-stored', text: 'Volver a descargar también las cartas ya guardadas (tarda más; úsalo, por ejemplo, para recuperar el formato original de cartas antiguas)' }),
        ),
      ),
      confirmLabel: 'Leer todo el buzón',
    });
    if (accepted) await startSync('full', { refreshStored: /** @type {HTMLInputElement} */ (refresh).checked });
  });
  clockTimer = clockTimer ?? setInterval(render, 1000);
  idleTimer = idleTimer ?? setInterval(() => {
    if (!document.hidden && !pollTimer) void refreshSyncStatus({ quiet: true });
  }, IDLE_POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !pollTimer) void refreshSyncStatus({ quiet: true });
  });
  render();
}
