import { AssignmentStatus } from '../constants.js';
import { isLetterPrinted } from '../entities/PrintStatus.js';

/** Status labels: every letter without an identified participant is "received"; one that needs a person is also "to review". */
export const RECEIVED_LABEL = 'Recibidos';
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
 * - Identified participant(s): their labels, and neither "Recibidos" nor "Revisar".
 * - Not identified: "Recibidos", plus "Revisar" while the letter waits for a person (NEEDS_REVIEW);
 *   a letter staff marked as nobody's (UNASSIGNED) keeps only "Recibidos".
 * The printed label requires every participant of the letter to have it printed.
 * `archive` (move out of the inbox) is independent of the labels: it only follows `moveEnabled`.
 * @param {{
 *   letter: import('../entities/Letter.js').Letter,
 *   participantsById: ReadonlyMap<string, { id: string, displayName: string }>,
 *   printStatusById: ReadonlyMap<string, import('../entities/PrintStatus.js').PrintStatus>,
 *   prefix: string,
 *   moveEnabled?: boolean,
 * }} input
 * @returns {{ labels: string[], printed: boolean, archive: boolean }}
 */
export function desiredLabels({ letter, participantsById, printStatusById, prefix, moveEnabled = false }) {
  const participants = letter.assignment.participantIds
    .map((id) => participantsById.get(id))
    .filter((participant) => participant !== undefined);
  const identified = [...new Set(participants.map((participant) => participantLabelName(prefix, participant)))].sort();
  const labels =
    identified.length > 0
      ? identified
      : letter.assignment.status === AssignmentStatus.UNASSIGNED
        ? [RECEIVED_LABEL]
        : [RECEIVED_LABEL, REVIEW_LABEL];
  const printed =
    participants.length > 0 && participants.every((participant) => isLetterPrinted(printStatusById.get(participant.id), letter));
  return { labels, printed, archive: moveEnabled && identified.length > 0 };
}
