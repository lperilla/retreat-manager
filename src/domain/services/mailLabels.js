import { AssignmentStatus } from '../constants.js';
import { isAutoReply, isNotLetter } from '../entities/Letter.js';
import { isLetterPrinted } from '../entities/PrintStatus.js';

/** Status label of a letter without an identified participant that needs a person. Letters without a participant otherwise just stay in the inbox (Gmail's own "Recibidos"). */
export const REVIEW_LABEL = 'Revisar';

/**
 * Gmail label name of a participant: "<prefix>/<display name>" (nested under the prefix), or just
 * the display name when the optional prefix is empty.
 * Characters Gmail rejects or that would create extra nesting are replaced by spaces.
 * @param {string} prefix
 * @param {{ id: string, displayName: string }} participant
 * @returns {string}
 */
export function participantLabelName(prefix, participant) {
  const name = String(participant.displayName ?? '')
    .replace(/[\\/,\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = name || participant.id;
  return (prefix ? `${prefix}/${base}` : base).slice(0, 200);
}

/**
 * Labels a letter should carry in Gmail, from the local database (the source of truth).
 * - Identified participant(s): their labels, and not "Revisar".
 * - Not identified: "Revisar" while the letter waits for a person (NEEDS_REVIEW); no label at all for a letter
 *   staff marked as nobody's (UNASSIGNED). Without labels it simply stays in the inbox.
 * - Marked by hand as "No es una carta": only the not-a-letter label (never "Revisar" nor a participant), and it always leaves the inbox.
 * - Automatic reply (confirmed by header): no labels at all; it is not a letter for anyone.
 * The printed label requires every participant of the letter to have it printed.
 * `archive` (move out of the inbox) is independent of the labels: it only follows `moveEnabled`.
 * @param {{
 *   letter: import('../entities/Letter.js').Letter,
 *   participantsById: ReadonlyMap<string, { id: string, displayName: string }>,
 *   printStatusById: ReadonlyMap<string, import('../entities/PrintStatus.js').PrintStatus>,
 *   prefix: string,
 *   notLetterLabel?: string,
 *   moveEnabled?: boolean,
 * }} input
 * @returns {{ labels: string[], printed: boolean, archive: boolean }}
 */
export function desiredLabels({ letter, participantsById, printStatusById, prefix, notLetterLabel = '', moveEnabled = false }) {
  if (notLetterLabel && isNotLetter(letter)) return { labels: [notLetterLabel], printed: false, archive: true };
  if (isAutoReply(letter)) return { labels: [], printed: false, archive: false };
  const participants = letter.assignment.participantIds
    .map((id) => participantsById.get(id))
    .filter((participant) => participant !== undefined);
  const identified = [...new Set(participants.map((participant) => participantLabelName(prefix, participant)))].sort();
  const labels =
    identified.length > 0
      ? identified
      : letter.assignment.status === AssignmentStatus.UNASSIGNED
        ? []
        : [REVIEW_LABEL];
  const printed =
    participants.length > 0 && participants.every((participant) => isLetterPrinted(printStatusById.get(participant.id), letter));
  return { labels, printed, archive: moveEnabled && identified.length > 0 };
}
