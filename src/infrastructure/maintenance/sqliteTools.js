import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '../../domain/errors.js';
import { COLLECTIONS } from '../persistence/sqlite/collections.js';
import { SCHEMA_VERSION, SqliteDatabase } from '../persistence/sqlite/SqliteDatabase.js';

/**
 * @param {string} reason
 * @param {Record<string, unknown>} [details]
 */
const restoreFailed = (reason, details = {}) => new AppError('PERSISTENCE_RESTORE_FAILED', 400, undefined, { reason, ...details });

/** @param {string} path */
async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Opens an existing database file read-only and checks that it is a healthy database of this
 * application (integrity, schema version, every table). It never modifies the file.
 * @param {string} file
 * @returns {Promise<import('node:sqlite').DatabaseSync>}  The open read-only connection.
 */
async function openValidated(file) {
  if (!(await exists(file))) throw restoreFailed('the file does not exist', { file });
  const { DatabaseSync } = await import('node:sqlite');
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const problems = /** @type {{ integrity_check: string }[]} */ (db.prepare('PRAGMA integrity_check').all()).map((row) => row.integrity_check).filter((line) => line !== 'ok');
    if (problems.length > 0) throw restoreFailed('integrity check failed', { problems });
    const tables = new Set(/** @type {{ name: string }[]} */ (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).map((row) => row.name));
    const missing = ['meta', ...COLLECTIONS.map((collection) => collection.name)].filter((name) => !tables.has(name));
    if (missing.length > 0) throw restoreFailed('it is not a database of this application', { missing });
    const version = /** @type {{ value: string } | undefined} */ (db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get());
    if (!version || Number(version.value) > SCHEMA_VERSION) throw restoreFailed('incompatible schema version', { version: version?.value ?? null, supported: SCHEMA_VERSION });
    return db;
  } catch (error) {
    db?.close();
    if (error instanceof AppError) throw error;
    throw restoreFailed('the file is not a valid SQLite database', { cause: String(error) });
  }
}

/**
 * Consistent copy of the database (safe while the application runs). The copy is verified.
 * @param {SqliteDatabase} database
 * @param {string} destination  Must not exist.
 */
export async function backupDatabase(database, destination) {
  if (await exists(destination)) throw new AppError('VALIDATION_ERROR', 400, undefined, { reason: 'the backup file already exists' });
  database.backupTo(destination);
  (await openValidated(destination)).close();
}

/**
 * Exports every collection to the JSON stores format (`{ version: 1, documents: [...] }`,
 * one `<collection>.json` per collection), so the data can be used by `PERSISTENCE=json`.
 * @param {SqliteDatabase} database
 * @param {string} directory
 * @returns {Promise<Record<string, number>>}  Documents exported per collection.
 */
export async function exportToJson(database, directory) {
  await mkdir(directory, { recursive: true });
  /** @type {Record<string, number>} */
  const counts = {};
  for (const { name, file } of COLLECTIONS) {
    const rows = /** @type {{ data: string }[]} */ (database.prepare(`SELECT data FROM ${name} ORDER BY rowid`).all());
    const documents = rows.map((row) => JSON.parse(row.data));
    await writeFile(join(directory, file), JSON.stringify({ version: 1, documents }, null, 2), 'utf8');
    counts[name] = documents.length;
  }
  return counts;
}

/**
 * Replaces the database at `target` with a validated copy. The application must be stopped.
 * The current database is saved to `safetyCopy` first; if anything fails before the swap,
 * the current database is untouched.
 * @param {{ source: string, target: string, safetyCopy: string }} options
 * @returns {Promise<void>}
 */
export async function restoreDatabase({ source, target, safetyCopy }) {
  const incoming = await openValidated(source);
  const staging = `${target}.restoring`;
  try {
    await rm(staging, { force: true });
    // A standalone, compact copy (the source may come with -wal/-shm files).
    incoming.exec(`VACUUM INTO '${staging.replace(/'/g, "''")}'`);
  } catch (error) {
    await rm(staging, { force: true });
    throw restoreFailed('cannot prepare the restored database', { cause: String(error) });
  } finally {
    incoming.close();
  }
  if (await exists(target)) {
    const current = await SqliteDatabase.open({ filePath: target });
    try {
      await backupDatabase(current, safetyCopy);
    } finally {
      current.close();
    }
  }
  await rm(`${target}-wal`, { force: true });
  await rm(`${target}-shm`, { force: true });
  await rename(staging, target);
}
