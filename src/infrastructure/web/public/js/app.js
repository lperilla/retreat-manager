/**
 * Dashboard entry point: hash router, boot sequence, shared actions.
 */
import { api } from './api.js';
import { initIcons } from './icons.js';
import { initAssignModal } from './assignModal.js';
import { initDashboard, loadDashboard } from './dashboardView.js';
import { initHome, loadHome } from './homeView.js';
import { $, h, replaceChildren, skeleton, withBusy } from './dom.js';
import { DEFAULT_RETREAT_NAME, formatRetreatDays, plural } from './format.js';
import { loadHistory } from './historyView.js';
import { loadParticipant } from './participantView.js';
import { loadParticipants } from './participantsView.js';
import { loadReview } from './reviewView.js';
import { initSettings, loadSettings } from './settingsView.js';
import { ASSIGNMENT_STATUS_LABELS } from './labels.js';
import { initSyncWidget, refreshSyncStatus } from './syncWidget.js';
import { on, state } from './state.js';
import { confirmDialog, showSummary, toast, toastError } from './ui.js';

const VIEWS = ['home', 'dashboard', 'participant', 'people', 'review', 'history', 'settings'];

/** @returns {{ view: string, param: string | null, mode?: 'list' | 'detail' | 'new' | 'edit' | 'rooms' | 'tables' | 'retreat' }} */
function parseRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const [first, ...rest] = hash.split('/');
  if (first === 'participante' && rest[0]) return { view: 'participant', param: decodeURIComponent(rest.join('/')) };
  if (first === 'habitaciones') return { view: 'people', param: null, mode: 'rooms' };
  if (first === 'retiro') return { view: 'people', param: null, mode: 'retreat' };
  if (first === 'mesas') return { view: 'people', param: null, mode: 'tables' };
  if (first === 'participantes') {
    if (!rest[0]) return { view: 'people', param: null, mode: 'list' };
    if (rest[0] === 'nuevo') return { view: 'people', param: null, mode: 'new' };
    return { view: 'people', param: decodeURIComponent(rest[0]), mode: rest[1] === 'editar' ? 'edit' : 'detail' };
  }
  if (first === 'cartas') return { view: 'dashboard', param: null };
  if (first === 'revisar') return { view: 'review', param: null };
  if (first === 'historial') return { view: 'history', param: null };
  if (first === 'configuracion') return { view: 'settings', param: null };
  return { view: 'home', param: null };
}

/**
 * @param {string} view
 */
function showView(view) {
  for (const name of VIEWS) $(`#view-${name}`).hidden = name !== view;
  // Top menu = sections (Dashboard, Cartas, Historial, Datos del retiro, Configuración).
  const module = view === 'home' || view === 'history' || view === 'people' || view === 'settings' ? view : 'letters';
  for (const link of document.querySelectorAll('[data-nav]')) {
    const active = /** @type {HTMLElement} */ (link).dataset.nav === module;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#letters-tabs').hidden = module !== 'letters';
  // A participant's letters page is reached from the dashboard.
  const tab = view === 'participant' ? 'dashboard' : view;
  for (const link of document.querySelectorAll('#letters-tabs [data-tab]')) {
    const active = /** @type {HTMLElement} */ (link).dataset.tab === tab;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.body.classList.toggle('has-batch-bar', view === 'dashboard' && state.selection.size > 0);
  $('#batch-bar').hidden = view !== 'dashboard' || state.selection.size === 0;
}

let routeToken = 0;

/**
 * @param {{ focus?: boolean }} [options]
 */
async function route({ focus = true } = {}) {
  if (state.info?.setupRequired) return;
  const token = ++routeToken;
  const { view, param, mode } = parseRoute();
  // "Datos del retiro" is only offered on the server computer, like "Configuración".
  if (view === 'people' && !state.info?.serverComputer) {
    window.location.hash = '#/';
    return;
  }
  showView(view);
  void refreshRetreatBanner();
  // Placeholders while the screen loads (only when navigating: refreshes after an action
  // keep the current content to avoid flicker).
  if (focus) {
    if (view === 'people') replaceChildren($('#view-people'), skeleton(6));
    else if (view === 'participant') replaceChildren($('#view-participant'), skeleton(6));
    else if (view === 'review' && $('#review-list').childElementCount === 0) replaceChildren($('#review-list'), skeleton(4));
    else if (view === 'dashboard' && $('#directory-body').childElementCount === 0) {
      replaceChildren($('#directory-body'), h('tr', {}, h('td', { colspan: '5' }, skeleton(5))));
    }
  }
  const titles = { home: 'Dashboard · Gestión del retiro', dashboard: 'Cartas · Gestión del retiro', review: 'Por revisar · Gestión del retiro', history: 'Historial · Gestión del retiro', settings: 'Configuración · Gestión del retiro' };
  if (view !== 'participant' && view !== 'people') document.title = titles[/** @type {keyof typeof titles} */ (view)];
  try {
    if (view === 'home') await loadHome();
    else if (view === 'dashboard') await loadDashboard();
    else if (view === 'participant' && param) await loadParticipant(param);
    else if (view === 'people') await loadParticipants({ mode: mode ?? 'list', id: param });
    else if (view === 'review') await loadReview();
    else if (view === 'history') await loadHistory();
    else if (view === 'settings') await loadSettings();
  } catch (error) {
    if (token === routeToken) toastError(error);
  }
  // New screen: start at the top (the top bar stays visible) and move keyboard focus to the content.
  if (focus && token === routeToken) {
    window.scrollTo({ top: 0 });
    $('#main').focus({ preventScroll: true });
  }
}

/** Generic app logo, used while the active retreat has none. */
const DEFAULT_LOGO = '/img/logo.svg';

const BANNER_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Active retreat name (and dates) under the app name in the top bar.
 * @param {any} retreat
 */
function showRetreatName(retreat) {
  const logo = /** @type {HTMLImageElement | null} */ (document.querySelector('.brand-logo'));
  if (logo) logo.src = retreat?.logo || DEFAULT_LOGO;
  const subtitle = document.getElementById('brand-retreat');
  if (!subtitle) return;
  const named = retreat?.name && retreat.name !== DEFAULT_RETREAT_NAME;
  const days = named ? formatRetreatDays(retreat.startDate, retreat.endDate) : null;
  subtitle.textContent = named ? [retreat.name, days].filter(Boolean).join(' · ') : '';
  subtitle.title = [subtitle.textContent, retreat?.location, retreat?.organizer].filter(Boolean).join(' · ');
  subtitle.hidden = !named;
}

/**
 * Top-bar retreat name, and a warning when the retreat is over and its personal data is
 * about to be deleted automatically.
 */
async function refreshRetreatBanner() {
  const banner = document.getElementById('retreat-banner');
  if (!banner) return;
  try {
    const retreat = await api.retreat();
    state.retreat = retreat;
    showRetreatName(retreat);
    if (!retreat.ended || !retreat.deletionDate) {
      banner.hidden = true;
      return;
    }
    $('#retreat-banner-text').textContent =
      `«${retreat.name}» ha terminado. Sus datos personales (participantes, alergias, contactos de emergencia, cartas y archivos) se borrarán automáticamente el ${BANNER_DATE.format(new Date(retreat.deletionDate))}${retreat.daysUntilDeletion !== null ? ` (en ${plural(retreat.daysUntilDeletion, 'día', 'días')})` : ''}. Exporta o imprime antes lo que necesites y recuerda borrar los correos en Gmail.`;
    banner.hidden = false;
  } catch {
    banner.hidden = true;
  }
}

async function recompute(/** @type {HTMLButtonElement} */ button) {
  const accepted = await confirmDialog({
    title: 'Volver a repartir las cartas',
    body: 'Se vuelve a calcular para quién es cada carta con la lista actual de participantes y apodos. Las asignaciones hechas a mano no se tocan. Normalmente no hace falta: se hace solo al cambiar participantes.',
    confirmLabel: 'Repartir de nuevo',
  });
  if (!accepted) return;
  await withBusy(button, async () => {
    try {
      const summary = await api.recompute();
      const changes = summary.changes.map((/** @type {any} */ change) => {
        /** @param {any} side */
        const describe = (side) =>
          side.participants.length > 0 ? side.participants.map((/** @type {any} */ p) => p.displayName).join(', ') : ASSIGNMENT_STATUS_LABELS[side.status];
        return h('li', {}, h('strong', { text: change.subject || '(Sin asunto)' }), `: ${describe(change.before)} → ${describe(change.after)}`);
      });
      showSummary(
        'Resultado del reparto',
        h(
          'div',
          {},
          h(
            'p',
            {},
            `Revisadas ${plural(summary.examined, 'carta', 'cartas')}: ${plural(summary.changed, 'cambio', 'cambios')}. `,
            `${plural(summary.manualOverrides, 'asignación manual respetada', 'asignaciones manuales respetadas')}. `,
            `Asignadas: ${summary.assigned} · Por revisar: ${summary.needsReview} · Sin asignar: ${summary.unassigned}.`,
          ),
          changes.length > 0 ? h('ul', { class: 'mb-0' }, changes) : h('p', { class: 'text-body-secondary mb-0', text: 'No ha cambiado ninguna asignación.' }),
          summary.truncated ? h('p', { class: 'small text-body-secondary mt-2 mb-0', text: 'Se muestran solo los primeros cambios.' }) : null,
        ),
      );
      void route({ focus: false });
    } catch (error) {
      toastError(error);
    }
  });
}

function showSetup() {
  $('#setup-card').hidden = false;
  for (const name of VIEWS) $(`#view-${name}`).hidden = true;
  /** @type {HTMLButtonElement} */ ($('#sync-now')).disabled = true;
  $('#enable-demo').addEventListener(
    'click',
    (event) =>
      void withBusy(/** @type {HTMLButtonElement} */ (event.currentTarget), async () => {
        try {
          state.info = await api.enableDemo();
          $('#setup-card').hidden = true;
          await start();
          toast('Modo demostración activado.');
        } catch (error) {
          toastError(error);
        }
      }),
    { once: true },
  );
}

async function start() {
  $('#demo-banner').hidden = !state.info.demoMode;
  $('#logout-item').hidden = !state.info.accessControl;
  // Configuración: only on the server computer.
  const settingsLink = document.querySelector('[data-nav="settings"]');
  if (settingsLink) /** @type {HTMLElement} */ (settingsLink.closest('li') ?? settingsLink).hidden = !state.info.serverComputer;
  $('#people-nav-item').hidden = !state.info.serverComputer;
  await refreshSyncStatus();
  await route({ focus: false });
}

async function boot() {
  initSyncWidget();
  initAssignModal();
  initDashboard();
  initHome();
  initSettings();
  initIcons();
  $('#recompute').addEventListener('click', (event) => void recompute(/** @type {HTMLButtonElement} */ (event.currentTarget)));
  window.addEventListener('hashchange', () => void route());
  on('data-changed', () => void route({ focus: false }));

  try {
    state.info = await api.appInfo();
  } catch (error) {
    toastError(error);
    return;
  }
  if (state.info.setupRequired) {
    showSetup();
    return;
  }
  await start();
}

void boot();
