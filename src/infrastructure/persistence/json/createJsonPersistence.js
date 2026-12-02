import { join } from 'node:path';

import { JsonAssignmentOverrideRepository } from './JsonAssignmentOverrideRepository.js';
import { JsonAuditLogRepository } from './JsonAuditLogRepository.js';
import { JsonLabelStateRepository } from './JsonLabelStateRepository.js';
import { JsonLetterStoreRepository } from './JsonLetterStoreRepository.js';
import { JsonPrintStatusRepository } from './JsonPrintStatusRepository.js';
import { JsonSyncStateRepository } from './JsonSyncStateRepository.js';
import { JsonParticipantRecordRepository, JsonRetreatRepository } from '../../../modules/participants/infrastructure/JsonParticipantStores.js';
import { ParticipantDirectory } from '../../../modules/participants/infrastructure/ParticipantDirectory.js';
import { createRoom, createTable } from '../../../modules/accommodation/domain/accommodation.js';
import { JsonAssignmentRepository, JsonPlaceRepository } from '../../../modules/accommodation/infrastructure/stores.js';

/**
 * @typedef {Object} PersistenceAdapters
 * @property {string} kind  'json' | 'memory' | 'mongo' | 'sqlite'
 * @property {import('../../../application/ports/LetterStoreRepositoryPort.js').LetterStoreRepositoryPort} letterStore
 * @property {import('../../../application/ports/SyncStateRepositoryPort.js').SyncStateRepositoryPort} syncStateRepository
 * @property {import('../../../application/ports/ParticipantRepositoryPort.js').ParticipantRepositoryPort} participantRepository
 *           Letters' view of the participants of the active retreat (served by the participants module).
 * @property {import('../../../modules/participants/application/ports.js').ParticipantRecordRepositoryPort} participantRecords
 * @property {import('../../../modules/participants/application/ports.js').RetreatRepositoryPort} retreats
 * @property {import('../../../modules/accommodation/application/ports.js').PlaceRepositoryPort} rooms
 * @property {import('../../../modules/accommodation/application/ports.js').PlaceRepositoryPort} tables
 * @property {import('../../../modules/accommodation/application/ports.js').AssignmentRepositoryPort} roomAssignments
 * @property {import('../../../modules/accommodation/application/ports.js').AssignmentRepositoryPort} tableAssignments
 * @property {import('../../../application/ports/PrintStatusRepositoryPort.js').PrintStatusRepositoryPort} printStatusRepository
 * @property {import('../../../application/ports/AssignmentOverrideRepositoryPort.js').AssignmentOverrideRepositoryPort} overrideRepository
 * @property {import('../../../application/ports/LabelStateRepositoryPort.js').LabelStateRepositoryPort} labelStateRepository
 * @property {import('../../../application/ports/AuditLogRepositoryPort.js').AuditLogRepositoryPort} auditLogRepository
 * @property {() => Promise<void>} close
 */

/**
 * Repositories over document stores. By default the stores are JSON files under `directory`
 * (or pure in-memory stores when `directory` is null: demo mode and tests). `storeFor` swaps
 * the document store of every collection (the SQLite persistence passes its own), so the
 * repositories are the same whatever the storage is.
 * @param {{
 *   directory: string | null,
 *   clock: import('../../../application/ports/ClockPort.js').ClockPort,
 *   runsTtlDays?: number,
 *   storeFor?: ((collection: string) => { read: Function, write: Function }) | null,
 *   kind?: string | null,
 *   onClose?: (() => Promise<void> | void) | null,
 * }} options
 * @returns {PersistenceAdapters}
 */
export function createJsonPersistence({ directory, clock, runsTtlDays = 90, storeFor = null, kind = null, onClose = null }) {
  const file = (/** @type {string} */ name) => (directory ? join(directory, name) : null);
  /** Where a collection lives: the injected store, or its JSON file. */
  const source = (/** @type {string} */ collection) => (storeFor ? { store: storeFor(collection) } : { filePath: file(`${collection}.json`) });
  // participant_records.json, not participants.json: that name is the hand-written
  // participants list (PARTICIPANTS_FILE) in the same data folder.
  const participantRecords = new JsonParticipantRecordRepository(source('participant_records'));
  const retreats = new JsonRetreatRepository(source('retreats'));
  return {
    kind: kind ?? (directory ? 'json' : 'memory'),
    letterStore: new JsonLetterStoreRepository(source('letters')),
    syncStateRepository: new JsonSyncStateRepository({
      ...(storeFor
        ? { stateStore: storeFor('sync_state'), runsStore: storeFor('sync_runs') }
        : { stateFilePath: file('sync_state.json'), runsFilePath: file('sync_runs.json') }),
      clock,
      runsTtlDays,
    }),
    participantRepository: new ParticipantDirectory({ records: participantRecords, retreats, clock }),
    participantRecords,
    retreats,
    rooms: new JsonPlaceRepository({ ...source('rooms'), create: createRoom }),
    tables: new JsonPlaceRepository({ ...source('tables'), create: createTable }),
    roomAssignments: new JsonAssignmentRepository(source('room_assignments')),
    tableAssignments: new JsonAssignmentRepository(source('table_assignments')),
    printStatusRepository: new JsonPrintStatusRepository(source('print_status')),
    overrideRepository: new JsonAssignmentOverrideRepository(source('assignment_overrides')),
    labelStateRepository: new JsonLabelStateRepository(source('mail_label_states')),
    auditLogRepository: new JsonAuditLogRepository(source('audit_log')),
    async close() {
      await onClose?.();
    },
  };
}
