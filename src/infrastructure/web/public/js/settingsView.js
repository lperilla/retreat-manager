/**
 * "Configuración": Gmail label options, which mail is read and the sync pace, in sections (one visible at a time).
 * Values are saved on the server (data/settings.json) and applied without restarting,
 * except the ones listed in `restartPending`, which need a restart (offered from here).
 * Only available on the server computer: other devices see a notice instead.
 */
import { api } from './api.js';
import { $, h, withBusy } from './dom.js';
import { state } from './state.js';
import { confirmDialog, toast, toastError } from './ui.js';

const SWITCH_FIELDS = ['labelsEnabled', 'moveEnabled', 'letterSheetEnabled', 'printCoverNotes'];
const TEXT_FIELDS = ['labelPrefix', 'printedLabel', 'notLetterLabel', 'query', 'startDate', 'labelId'];
const NUMBER_FIELDS = ['requestsPerSecond', 'concurrency', 'syncIntervalMinutes'];
const FIELD_NAMES = {
  labelsEnabled: 'Activar etiquetas de Gmail',
  moveEnabled: 'Mover a su etiqueta los correos identificados',
  letterSheetEnabled: 'Actualizar una hoja de Google Drive',
  printCoverNotes: 'Imprimir también los correos que solo acompañan a un adjunto',
  labelPrefix: 'Etiqueta padre de los participantes',
  printedLabel: 'Etiqueta de cartas impresas',
  notLetterLabel: 'Etiqueta de correos que no son cartas',
  query: 'Búsqueda de Gmail',
  startDate: 'Leer desde el día',
  labelId: 'Id de etiqueta de Gmail',
  requestsPerSecond: 'Descargas por segundo',
  concurrency: 'Descargas simultáneas',
  syncIntervalMinutes: 'Buscar cartas nuevas cada (minutos)',
};

/**
 * Help shown from the (i) button next to each field: what it is, what it does and an example.
 * @type {Record<string, string>}
 */
const HELP = {
  labelsEnabled:
    'Qué es: un interruptor general. Qué hace: si está activado, la aplicación crea en Gmail una etiqueta por participante y la pone en sus correos; también pone la etiqueta de «impresas» cuando se imprimen. Para qué sirve: poder ver y filtrar las cartas directamente en Gmail. Necesita un permiso más amplio de Gmail: tras activarlo y guardar, pulsa «Conceder permiso» (aparece en esta pantalla).',
  moveEnabled:
    'Qué es: un interruptor independiente de las etiquetas. Qué hace: si está activado, los correos asignados a un participante salen de la bandeja de entrada de Gmail (quedan bajo su etiqueta). Los que siguen pendientes (Revisar) no se mueven. Si está desactivado, los correos no se mueven, pero se etiquetan igual. Al desactivarlo no se devuelven a la bandeja los ya movidos.',
  letterSheetEnabled:
    'Qué es: un interruptor. Qué hace: si está activado, tras cada búsqueda automática de cartas la aplicación actualiza una hoja de Google que ella misma crea en tu Drive, con las cartas recibidas e impresas de cada participante (solo nombre y números). Para qué sirve: que otras personas vean cómo va el retiro sin entrar en la aplicación; la hoja se comparte desde Drive. Necesita un permiso de Google (botón «Conceder permiso») y la API de Google Sheets activada.',
  printCoverNotes:
    'Qué es: un interruptor. Qué hace: algunos correos solo traen un texto como «Adjunto la carta para Ana» y la carta de verdad es el PDF, Word u ODT adjunto. Desactivado (lo normal), esos correos no imprimen su texto: de un Word u ODT sale la hoja sin la nota y el PDF va en «PDF de adjuntos». Activado, se imprime también ese texto. Imprimir una carta suelta («Imprimir esta carta») siempre imprime el correo completo.',
  labelPrefix:
    'Qué es: la etiqueta padre bajo la que se agrupan todas las etiquetas de participante. Qué hace: la aplicación crea esa etiqueta en Gmail y cuelga de ella una etiqueta por participante, como una carpeta. Ejemplo: con «Retiro» verás «Retiro» y dentro «María García», «Juan Pérez»…; vacío, las etiquetas de participante quedan sueltas. Al cambiarla, las antiguas se quitan de los correos y se borran de Gmail.',
  printedLabel:
    'Qué es: el nombre de la etiqueta que se añade a una carta cuando está impresa. Qué hace: se pone al marcarla como impresa (o al exportar marcando como impresas) y se quita si la desmarcas. Para qué sirve: distinguir en Gmail lo que ya se imprimió de lo que falta.',
  notLetterLabel:
    'Qué es: el nombre de la etiqueta de los correos que marcas como «No es una carta». Qué hace: esos correos reciben esta etiqueta, salen de la bandeja de entrada y pierden la etiqueta «Revisar». Si los marcas como «Sí es una carta» vuelven a la bandeja y se quita esta etiqueta.',
  query:
    'Qué es: una búsqueda de Gmail que limita qué correos se tratan como cartas. Qué hace: solo se leen los mensajes que cumplan la búsqueda. Ejemplos: «to:cartas@ejemplo.com» o «-from:noreply@». Vacío = todos los correos recibidos (salvo spam, papelera y borradores). Si lo cambias, la siguiente sincronización vuelve a leer todo el buzón.',
  startDate:
    'Qué es: el primer día cuyos correos se leen. Qué hace: ignora todo lo recibido antes de esa fecha. Para qué sirve: no importar correos de retiros anteriores y hacer más rápida la primera sincronización. Vacío = sin límite. Si lo cambias, la siguiente sincronización vuelve a leer todo el buzón.',
  labelId:
    'Qué es: el identificador interno de una etiqueta que ya existe en Gmail (algo como Label_1234567890). Qué hace: si lo pones, solo se leen los correos que tengan esa etiqueta, y la búsqueda de arriba se ignora. Para qué sirve: leer solo una carpeta concreta del buzón. Vacío = no se usa.',
  requestsPerSecond:
    'Qué es: el número máximo de correos que se descargan de Gmail por segundo. Qué hace: reparte las descargas para no superar el límite por minuto de Gmail. Para qué sirve: evitar el error «Quota exceeded» en sincronizaciones grandes. Si aparece, bájalo (por ejemplo a 3). 0 = sin límite.',
  concurrency:
    'Qué es: cuántos correos se descargan a la vez. Qué hace: más descargas simultáneas acaban antes pero gastan más cuota de Gmail. Para qué sirve: ajustar la velocidad; si Gmail se queja de cuota, bájalo a 2.',
  syncIntervalMinutes:
    'Qué es: cada cuántos minutos la aplicación busca cartas nuevas sola. Qué hace: lanza una sincronización incremental automática con esa frecuencia. Ejemplo: 15 = cada 15 minutos. 0 = solo cuando pulsas «Buscar cartas nuevas». Este cambio se aplica al reiniciar la aplicación.',
};

/** Adds an (i) button after each field label that opens its help (closes when clicking elsewhere). */
function addHelpButtons() {
  const bootstrap = /** @type {any} */ (window).bootstrap;
  for (const [key, text] of Object.entries(HELP)) {
    const label = document.querySelector(`label[for="set-${key}"]`);
    if (!label || label.querySelector('.info-btn')) continue;
    const name = FIELD_NAMES[/** @type {keyof typeof FIELD_NAMES} */ (key)];
    const button = h('button', {
      type: 'button',
      class: 'btn btn-link btn-sm p-0 ms-1 align-baseline info-btn',
      'aria-label': `Qué es «${name}»`,
      'data-bs-toggle': 'popover',
      'data-bs-trigger': 'focus',
      'data-bs-placement': 'top',
      'data-bs-title': name,
      'data-bs-content': text,
      text: 'ⓘ',
    });
    label.append(button);
    bootstrap?.Popover.getOrCreateInstance(button);
  }
}

/** @type {any} */
let loaded = null;

/** @param {string} key @returns {HTMLInputElement} */
const field = (key) => /** @type {HTMLInputElement} */ ($(`#set-${key}`));

function showPrefixExample() {
  const prefix = field('labelPrefix').value.trim();
  $('#set-labelPrefix-example').textContent = prefix ? `En Gmail: «${prefix}» y dentro «María García»` : 'En Gmail: «María García» (sin etiqueta padre)';
}

/**
 * @param {string} key
 * @param {any} value
 */
function describeDefault(key, value) {
  if (typeof value === 'boolean') return value ? 'activado' : 'desactivado';
  if (value === '' || value === null || value === undefined) return 'vacío';
  if (key === 'requestsPerSecond' && Number(value) === 0) return '0 (sin límite)';
  return String(value);
}

/** Shows "Por defecto: …" under every field (created once). */
function showDefaults(defaults) {
  for (const key of [...SWITCH_FIELDS, ...TEXT_FIELDS, ...NUMBER_FIELDS]) {
    const input = field(key);
    let hint = document.getElementById(`set-${key}-default`);
    if (!hint) {
      hint = h('div', { class: 'form-text', id: `set-${key}-default` });
      // For the switch, the hint goes under its whole row.
      (input.closest('.form-check') ?? input).after(hint);
    }
    hint.textContent = `Por defecto: ${describeDefault(key, defaults[key])}`;
  }
}

/** @param {any} data */
function showRestart(data) {
  const pending = data.restartPending ?? [];
  $('#settings-restart').hidden = pending.length === 0;
  if (pending.length === 0) return;
  const names = pending.map((/** @type {keyof typeof FIELD_NAMES} */ key) => `«${FIELD_NAMES[key]}»`).join(', ');
  $('#settings-restart-text').textContent = data.canRestart
    ? `Estos cambios se aplicarán al reiniciar la aplicación: ${names}.`
    : `Estos cambios se aplicarán al reiniciar la aplicación: ${names}. Páala y vuelve a arrancarla con start.cmd (esta ventana no puede reiniciarla).`;
  $('#settings-restart-btn').hidden = !data.canRestart;
}

/**
 * A feature is on but the Google token lacks its permission.
 * @param {any} data
 */
function permissionMissing({ values, tokenHasLabelScope, tokenHasSheetScope }) {
  return Boolean((values.labelsEnabled && tokenHasLabelScope === false) || (values.letterSheetEnabled && tokenHasSheetScope === false));
}

/** Link, last update and last error of the letter counts spreadsheet. @param {any} data */
function showLetterSheet({ values, letterSheet }) {
  const visible = Boolean(values.letterSheetEnabled && letterSheet.enabled);
  $('#settings-sheet').hidden = !visible;
  if (!visible) return;
  const info = $('#settings-sheet-info');
  const parts = [];
  if (letterSheet.url) parts.push(h('a', { href: letterSheet.url, target: '_blank', rel: 'noopener', text: 'Abrir la hoja en Drive' }));
  if (letterSheet.lastPublishedAt) parts.push(`Actualizada el ${new Date(letterSheet.lastPublishedAt).toLocaleString('es-ES')}`);
  if (letterSheet.lastError) parts.push(h('span', { class: 'text-danger', text: `Último error: ${letterSheet.lastError}` }));
  if (parts.length === 0) parts.push('Aún no se ha creado: se creará en la próxima búsqueda de cartas, o pulsa «Actualizar ahora».');
  info.replaceChildren(...parts.flatMap((part, index) => (index === 0 ? [part] : [' · ', part])));
}

/** @param {any} data */
function fill(data) {
  loaded = data;
  const { values } = data;
  for (const key of SWITCH_FIELDS) field(key).checked = Boolean(values[key]);
  for (const key of TEXT_FIELDS) field(key).value = values[key] ?? '';
  for (const key of NUMBER_FIELDS) field(key).value = String(values[key] ?? '');
  $('#settings-demo').hidden = !data.demoMode;
  $('#settings-scope').hidden = !permissionMissing(data);
  showLetterSheet(data);
  /** @type {HTMLButtonElement} */ ($('#settings-authorize')).hidden = !data.canAuthorizeHere;
  $('#settings-status').textContent = '';
  showDefaults(data.defaults);
  showRestart(data);
  showPrefixExample();
}

/**
 * Shows only the chosen section; the fields of the others stay in the form, so saving,
 * discarding and restoring defaults still apply to everything.
 * @param {string} key  `data-settings-panel` value.
 */
function showSection(key) {
  for (const panel of document.querySelectorAll('[data-settings-panel]')) {
    /** @type {HTMLElement} */ (panel).hidden = /** @type {HTMLElement} */ (panel).dataset.settingsPanel !== key;
  }
  for (const tab of document.querySelectorAll('[data-settings-tab]')) {
    const active = /** @type {HTMLElement} */ (tab).dataset.settingsTab === key;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'true');
    else tab.removeAttribute('aria-current');
  }
  /** @type {HTMLSelectElement} */ ($('#settings-section')).value = key;
}

export async function loadSettings() {
  const server = Boolean(state.info?.serverComputer);
  $('#settings-remote').hidden = server;
  $('#settings-form').hidden = !server;
  if (server) fill(await api.settings());
}

/**
 * "Conceder permiso": the server opens Google's page in its own browser; this page waits until
 * the new permission is saved (up to 5 minutes).
 */
async function authorizeGmail() {
  const status = $('#settings-authorize-status');
  const button = /** @type {HTMLButtonElement} */ ($('#settings-authorize'));
  button.disabled = true;
  try {
    const { authUrl } = await api.authorizeGmail();
    status.replaceChildren(
      'Se ha abierto el navegador: inicia sesión con la cuenta de Gmail de las cartas y acepta los permisos. Si no se ha abierto, ',
      h('a', { href: authUrl, target: '_blank', rel: 'noopener', text: 'abre este enlace' }),
      '.',
    );
    for (let waited = 0; waited < 300; waited += 2) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const data = await api.settings();
      if (!permissionMissing(data)) {
        fill(data);
        status.textContent = '';
        toast('Permiso concedido: la aplicación ya puede usar las funciones de Google que has activado.');
        return;
      }
      if (!data.authorizing) break;
    }
    status.textContent = 'No se ha recibido el permiso. Vuelve a pulsar «Conceder permiso» y acepta en la página de Google.';
  } catch (error) {
    status.textContent = '';
    toastError(error);
  } finally {
    button.disabled = false;
  }
}

function collect() {
  /** @type {Record<string, unknown>} */
  const values = Object.fromEntries(SWITCH_FIELDS.map((key) => [key, field(key).checked]));
  for (const key of TEXT_FIELDS) values[key] = field(key).value.trim();
  for (const key of NUMBER_FIELDS) values[key] = field(key).value.trim();
  return values;
}

/** After asking for the restart: waits until the app answers again, then reloads the page. */
async function waitForRestart() {
  $('#settings-status').textContent = 'Reiniciando la aplicación…';
  await new Promise((resolve) => setTimeout(resolve, 3000));
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (response.ok) {
        window.location.reload();
        return;
      }
    } catch {
      // Still restarting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  $('#settings-status').textContent = 'La aplicación no responde todavía. Recarga la página en unos segundos.';
}

export function initSettings() {
  addHelpButtons();
  $('#settings-nav').addEventListener('click', (event) => {
    const tab = /** @type {HTMLElement} */ (event.target).closest('[data-settings-tab]');
    if (tab) showSection(/** @type {HTMLElement} */ (tab).dataset.settingsTab ?? '');
  });
  $('#settings-section').addEventListener('change', (event) => showSection(/** @type {HTMLSelectElement} */ (event.target).value));
  field('labelPrefix').addEventListener('input', showPrefixExample);
  $('#settings-reset').addEventListener('click', () => {
    if (loaded) fill(loaded);
  });
  $('#settings-defaults').addEventListener('click', () => {
    if (!loaded) return;
    const { defaults } = loaded;
    for (const key of SWITCH_FIELDS) field(key).checked = Boolean(defaults[key]);
    for (const key of [...TEXT_FIELDS, ...NUMBER_FIELDS]) field(key).value = String(defaults[key] ?? '');
    showPrefixExample();
    $('#settings-status').textContent = 'Valores por defecto cargados. Pulsa Guardar para aplicarlos.';
  });
  $('#settings-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void withBusy(/** @type {HTMLButtonElement} */ ($('#settings-save')), async () => {
      try {
        const saved = await api.saveSettings(collect());
        fill(saved);
        $('#settings-status').textContent = 'Guardado.';
        const pending = (saved.restartPending ?? []).length > 0;
        toast(saved.labelsUpdating ? 'Configuración guardada. Las etiquetas de Gmail se están actualizando; las antiguas se quitarán.' : pending ? 'Configuración guardada. Hay cambios que necesitan reiniciar.' : saved.reloaded ? 'Configuración guardada y aplicada.' : 'Configuración guardada.');
      } catch (error) {
        toastError(error);
      }
    });
  });
  $('#settings-authorize').addEventListener('click', () => void authorizeGmail());
  $('#settings-sheet-publish').addEventListener('click', () => {
    void withBusy(/** @type {HTMLButtonElement} */ ($('#settings-sheet-publish')), async () => {
      try {
        const result = await api.publishLetterSheet();
        toast(result.published ? 'Hoja de Drive actualizada.' : 'La hoja de Drive ya estaba al día.');
      } catch (error) {
        toastError(error);
      }
      await api.settings().then(fill).catch(toastError);
    });
  });
  $('#settings-labels-reset').addEventListener('click', () => {
    void (async () => {
      const accepted = await confirmDialog({
        title: 'Inicializar etiquetas',
        body: 'Se borrarán de Gmail las etiquetas de la aplicación (etiqueta padre, participantes e «Impreso») y se volverán a crear y aplicar a los correos. Puede tardar varios minutos.',
        confirmLabel: 'Inicializar',
      });
      if (!accepted) return;
      await withBusy(/** @type {HTMLButtonElement} */ ($('#settings-labels-reset')), async () => {
        try {
          const result = await api.resetLabels();
          toast(`Etiquetas inicializadas: ${result.applied} correos etiquetados${result.failed ? `, ${result.failed} con error` : ''}.`);
        } catch (error) {
          toastError(error);
        }
      });
    })();
  });
  $('#settings-restart-btn').addEventListener('click', () => {
    void (async () => {
      const accepted = await confirmDialog({
        title: 'Reiniciar la aplicación',
        body: 'La aplicación se para y se vuelve a arrancar (tarda unos segundos). Los datos se conservan. Esta página se recargará sola.',
        confirmLabel: 'Reiniciar',
      });
      if (!accepted) return;
      try {
        await api.restart();
        await waitForRestart();
      } catch (error) {
        toastError(error);
      }
    })();
  });
}
