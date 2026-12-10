/**
 * Batch export / print actions. After an export or a print, staff are asked (with
 * confirmation) whether the participants should be marked as printed.
 */
import { api } from './api.js';
import { h } from './dom.js';
import { lettersLabel, plural } from './format.js';
import { emit, state } from './state.js';
import { confirmDialog, toast, toastError } from './ui.js';

/**
 * @param {string} url
 * @param {string} filename
 */
function triggerDownload(url, filename) {
  const link = h('a', { href: url, download: filename, class: 'd-none' });
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * @param {string[]} participantIds
 * @param {string[] | null} [messageIds]  Only these letters were printed.
 */
async function offerMarkPrinted(participantIds, messageIds = null) {
  const accepted = await confirmDialog({
    title: messageIds ? '¿Marcar como impresas?' : '¿Marcar como impresos?',
    body: messageIds
      ? `Se ${messageIds.length === 1 ? 'marcará la carta' : `marcarán ${messageIds.length} cartas`} como impresa${messageIds.length === 1 ? '' : 's'}. Las cartas que lleguen después aparecerán como nuevas.`
      : `Se marcará${participantIds.length === 1 ? '' : 'n'} ${plural(participantIds.length, 'participante', 'participantes')} como «Impresa». Las cartas que lleguen después aparecerán como nuevas.`,
    confirmLabel: 'Marcar como impresas',
    cancelLabel: 'Ahora no',
  });
  if (!accepted) return;
  try {
    await api.updatePrintStatus(participantIds, 'printed', messageIds ?? undefined);
    toast('Estado de impresión actualizado.');
    emit('data-changed');
  } catch (error) {
    toastError(error);
  }
}

/**
 * @param {string[]} participantIds
 * @param {'html' | 'txt' | 'json' | 'pdf'} format  'pdf' = every PDF attachment merged into one file.
 * @param {string | null} [afterDate]
 * @param {string[] | null} [messageIds]  Export only these letters (the new ones of a participant).
 * @param {boolean} [onlyUnprinted]  Export only the letters of each participant not printed yet (batch).
 */
export async function exportLetters(participantIds, format, afterDate = null, messageIds = null, onlyUnprinted = false) {
  if (participantIds.length === 0) {
    toast('Selecciona al menos un participante.', 'warning');
    return;
  }
  try {
    const result = await api.createExport({ participantIds, format, afterDate, messageIds, onlyUnprinted, includeAttachments: state.includeAttachments, originalFormat: state.originalFormat });
    if (format === 'pdf') {
      // Shown in a tab (the viewer prints and saves), not downloaded: the file also stays in the export folder.
      window.open(`${result.downloadUrl}?inline=1`, '_blank', 'noopener');
      toast('PDF de adjuntos listo: todos los PDF adjuntos en un solo archivo, en el orden de las cartas.');
      await offerMarkPrinted(result.participantIds, messageIds);
      return;
    }
    triggerDownload(result.downloadUrl, result.filename);
    toast(`Exportación lista: ${plural(result.participantCount, 'participante', 'participantes')}, ${lettersLabel(result.letterCount)}.`);
    await offerMarkPrinted(result.participantIds, messageIds);
  } catch (error) {
    toastError(error);
  }
}

/**
 * Opens the printable packet of ONE participant in a new tab and asks afterwards. Letters that only
 * accompany an attachment are left out, unless a single letter is printed on purpose (`individual`).
 * @param {string} participantId
 * @param {string | null} [afterDate]
 * @param {{ messageIds?: string[] | null, individual?: boolean }} [options]
 *   messageIds  Print only these letters (one letter, or the new ones of a participant).
 *   individual  "Imprimir esta carta": print that letter as it is, even a cover note.
 */
export async function printLetters(participantId, afterDate = null, { messageIds = null, individual = false } = {}) {
  const params = new URLSearchParams({ participantIds: participantId, autoprint: '1' });
  if (afterDate) params.set('afterDate', afterDate);
  if (messageIds) params.set('messageIds', messageIds.join(','));
  if (individual) params.set('individual', '1');
  if (!state.includeAttachments) params.set('includeAttachments', '0');
  if (!state.originalFormat) params.set('originalFormat', '0');
  window.open(`/print?${params.toString()}`, '_blank', 'noopener');
  await offerMarkPrinted([participantId], messageIds);
}
