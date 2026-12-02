import { createJsonPersistence } from '../json/createJsonPersistence.js';
import { COLLECTIONS } from './collections.js';
import { migrateJsonToSqlite } from './migrateJsonToSqlite.js';
import { SqliteDatabase } from './SqliteDatabase.js';
import { SqliteDocumentStore } from './SqliteDocumentStore.js';

/**
 * SQLite persistence: the same repositories as the JSON persistence over SQLite document
 * stores. Opens the database, migrates the JSON files of an existing installation once
 * (see `migrateJsonToSqlite`) and refuses to start if that fails.
 *
 * @param {{
 *   filePath: string | null,
 *   jsonDirectory?: string | null,
 *   clock: import('../../../application/ports/ClockPort.js').ClockPort,
 *   logger: { info: Function, warn: Function },
 *   runsTtlDays?: number,
 * }} options  `filePath` null → in-memory database (tests); no migration then.
 */
export async function createSqlitePersistence({ filePath, jsonDirectory = null, clock, logger, runsTtlDays = 90 }) {
  const database = await SqliteDatabase.open({ filePath });
  try {
    if (filePath && jsonDirectory) await migrateJsonToSqlite({ database, jsonDirectory, clock, logger });
  } catch (error) {
    database.close();
    throw error;
  }
  const stores = new Map(COLLECTIONS.map(({ name }) => [name, new SqliteDocumentStore({ database, collection: name })]));
  const adapters = createJsonPersistence({
    directory: null,
    clock,
    runsTtlDays,
    storeFor: (collection) => /** @type {SqliteDocumentStore} */ (stores.get(collection)),
    kind: 'sqlite',
    onClose: () => database.close(),
  });
  return Object.assign(adapters, { database });
}
