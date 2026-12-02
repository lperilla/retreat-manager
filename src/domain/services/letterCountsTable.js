import { isParticipantActive, sortParticipantsByName } from '../entities/Participant.js';
import { participantPrintState } from '../entities/PrintStatus.js';
import { groupLettersByParticipant } from './grouping.js';

/** Column titles of the table published for people who must not see the app. */
export const LETTER_COUNTS_HEADER = Object.freeze(['Nombre', 'Primer apellido', 'Segundo apellido', 'Cartas recibidas', 'Cartas impresas']);

/**
 * @typedef {Object} LetterCountsTable
 * @property {readonly string[]} header
 * @property {ReadonlyArray<ReadonlyArray<string | number>>} rows  One row per active participant, alphabetical.
 */

/**
 * @param {import('../entities/Participant.js').Participant} participant
 * @returns {[string, string, string]}
 */
function nameColumns({ displayName, nameParts }) {
  return nameParts ? [nameParts.givenNames, nameParts.firstSurname, nameParts.secondSurname ?? ''] : [displayName, '', ''];
}

/**
 * Letters received and printed per active participant, with nothing else: no letter content,
 * senders or personal data. Withdrawn participants are left out, as in the dashboard.
 * @param {{
 *   participants: readonly import('../entities/Participant.js').Participant[],
 *   letters: readonly import('../entities/Letter.js').Letter[],
 *   printStatuses: readonly import('../entities/PrintStatus.js').PrintStatus[],
 * }} input
 * @returns {LetterCountsTable}
 */
export function buildLetterCountsTable({ participants, letters, printStatuses }) {
  const active = sortParticipantsByName(participants.filter(isParticipantActive));
  const statusByParticipant = new Map(printStatuses.map((status) => [status.participantId, status]));
  const lettersByParticipant = groupLettersByParticipant(letters, active.map((participant) => participant.id));
  const rows = active.map((participant) => {
    const own = lettersByParticipant.get(participant.id) ?? [];
    const { printedCount } = participantPrintState(statusByParticipant.get(participant.id), own);
    return [...nameColumns(participant), own.length, printedCount];
  });
  return { header: LETTER_COUNTS_HEADER, rows };
}
