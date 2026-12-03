/**
 * Dashboard (home): last synchronization, letters pending assignment, novelties, recent
 * letters and a bar chart of letters received per day for a date range.
 */
import { api } from './api.js';
import { renderNovelties } from './dashboardView.js';
import { $, h, replaceChildren } from './dom.js';
import { DEFAULT_RETREAT_NAME, formatDateTime, formatRetreatDays, plural } from './format.js';
import { state } from './state.js';
import { toastError } from './ui.js';

const RECENT_LETTERS = 8;
const DAY_LABEL = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * @param {any} sync
 */
function renderSync(sync) {
  const last = sync?.lastAttemptAt ?? sync?.lastSuccessAt ?? null;
  $('#home-sync-value').textContent = last ? formatDateTime(last) : 'Todavía no se ha buscado';
  $('#home-sync-detail').textContent = sync?.lastSyncFailed ? 'La última sincronización falló.' : last ? 'Última ejecución registrada.' : '';
}

/**
 * @param {any[]} messages
 */
function renderRecent(messages) {
  replaceChildren(
    $('#home-recent'),
    messages.length === 0
      ? h('li', { class: 'text-body-secondary', text: 'Todavía no hay cartas.' })
      : messages.map((/** @type {any} */ letter) => {
          const to = letter.participants.length > 0 ? letter.participants.map((/** @type {any} */ p) => p.displayName).join(', ') : 'Sin asignar';
          return h(
            'li',
            { class: 'd-flex flex-wrap justify-content-between gap-2 py-1 border-bottom' },
            h('span', {}, h('strong', { text: letter.subject || '(Sin asunto)' }), h('span', { class: 'text-body-secondary', text: ` · ${to}` })),
            h('time', { class: 'small text-body-secondary', datetime: letter.receivedAt, text: formatDateTime(letter.receivedAt) }),
          );
        }),
  );
}

/**
 * @param {{ total: number, days: { date: string, count: number }[] }} stats
 */
function renderChart(stats) {
  $('#home-chart-total').textContent = `${plural(stats.total, 'carta recibida', 'cartas recibidas')} en el periodo seleccionado.`;
  const max = Math.max(1, ...stats.days.map((day) => day.count));
  // Show about 12 day labels at most so they never overlap.
  const labelEvery = Math.ceil(stats.days.length / 12);
  replaceChildren(
    $('#home-chart'),
    stats.days.map((day, index) => {
      const bar = h('div', { class: 'letter-chart-bar' });
      bar.style.height = `${(day.count / max) * 100}%`;
      return h(
        'div',
        { class: 'letter-chart-col', title: `${DAY_LABEL.format(new Date(`${day.date}T00:00:00Z`))}: ${plural(day.count, 'carta', 'cartas')}` },
        h('span', { class: 'letter-chart-count', text: day.count > 0 ? String(day.count) : '' }),
        h('div', { class: 'letter-chart-track' }, bar),
        h('span', { class: 'letter-chart-day', text: index % labelEvery === 0 ? DAY_LABEL.format(new Date(`${day.date}T00:00:00Z`)) : '' }),
      );
    }),
  );
}

async function loadChart() {
  const from = /** @type {HTMLInputElement} */ ($('#home-from'));
  const to = /** @type {HTMLInputElement} */ ($('#home-to'));
  const stats = await api.letterStats(from.value, to.value);
  // First load: the server picks the default range; show it in the inputs.
  from.value = stats.from;
  to.value = stats.to;
  renderChart(stats);
}

/**
 * @param {any} retreat
 */
function renderRetreat(retreat) {
  const named = retreat?.name && retreat.name !== DEFAULT_RETREAT_NAME;
  const details = [named ? retreat.name : null, formatRetreatDays(retreat?.startDate, retreat?.endDate), retreat?.location, retreat?.organizer].filter(Boolean);
  $('#home-retreat').textContent = details.join(' · ');
  const logo = /** @type {HTMLImageElement} */ ($('#home-logo'));
  logo.hidden = !retreat?.logo;
  if (retreat?.logo) logo.src = retreat.logo;
}

/**
 * "12 de participantes activos · 3 de dados de baja": the letters of withdrawn participants are
 * part of the total but not of the retreat, so staff do not mistake them for pending work.
 * @param {{ totalLetters: number, lettersOfActive: number, lettersOfWithdrawn: number }} kpis
 */
function totalBreakdown(kpis) {
  const parts = [`${kpis.lettersOfActive} de participantes activos`];
  if (kpis.lettersOfWithdrawn > 0) parts.push(`${kpis.lettersOfWithdrawn} de dados de baja`);
  const unknown = kpis.totalLetters - kpis.lettersOfActive - kpis.lettersOfWithdrawn;
  if (unknown > 0) parts.push(`${unknown} sin destinatario`);
  return parts.join(' · ');
}

export async function loadHome() {
  const [overview, fresh, recent] = await Promise.all([api.dashboard(), api.newLetters(), api.mail({ limit: RECENT_LETTERS })]);
  renderSync(overview.sync);
  $('#home-pending-count').textContent = String(overview.kpis.reviewQueueSize);
  $('#home-total-count').textContent = String(overview.kpis.totalLetters);
  $('#home-total-breakdown').textContent = totalBreakdown(overview.kpis);
  $('#nav-review-count').textContent = String(overview.kpis.reviewQueueSize);
  $('#tab-review-count').textContent = String(overview.kpis.reviewQueueSize);
  renderNovelties(fresh);
  renderRecent(recent.messages);
  renderRetreat(state.retreat);
  await loadChart();
}

export function initHome() {
  $('#home-range').addEventListener('submit', (event) => event.preventDefault());
  for (const id of ['#home-from', '#home-to']) {
    $(id).addEventListener('change', () => void loadChart().catch(toastError));
  }
}
