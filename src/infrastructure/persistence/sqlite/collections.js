/**
 * Document collections kept in SQLite. They mirror the JSON files of the JSON persistence
 * (`<file>` inside the data folder) one to one, so the stored documents are the same objects.
 * `idField` is the field of the document that is its key.
 */
export const COLLECTIONS = Object.freeze([
  { name: 'letters', file: 'letters.json', idField: 'messageId' },
  { name: 'participant_records', file: 'participant_records.json', idField: 'id' },
  { name: 'retreats', file: 'retreats.json', idField: 'id' },
  { name: 'rooms', file: 'rooms.json', idField: 'id' },
  { name: 'tables', file: 'tables.json', idField: 'id' },
  { name: 'room_assignments', file: 'room_assignments.json', idField: 'participantId' },
  { name: 'table_assignments', file: 'table_assignments.json', idField: 'participantId' },
  { name: 'print_status', file: 'print_status.json', idField: 'participantId' },
  { name: 'assignment_overrides', file: 'assignment_overrides.json', idField: 'messageId' },
  { name: 'mail_label_states', file: 'mail_label_states.json', idField: 'messageId' },
  { name: 'sync_state', file: 'sync_state.json', idField: 'id' },
  { name: 'sync_runs', file: 'sync_runs.json', idField: 'id' },
  { name: 'audit_log', file: 'audit_log.json', idField: 'id' },
]);

/** Table names are interpolated into SQL: only these are ever accepted. */
export const COLLECTION_NAMES = new Set(COLLECTIONS.map((collection) => collection.name));

export const DATABASE_FILE = 'retreat.sqlite';
