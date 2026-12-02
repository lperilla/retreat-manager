import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AppError } from '../../../domain/errors.js';
import { COLLECTIONS } from './collections.js';

/**
 * @param {string} reason
 * @param {Record<string, unknown>} [details]
 */
const failed = (reason, details = {}) => new AppError('PERSISTENCE_MIGRATION_FAILED', 500, undefined, { reason, ...details });

/**
 * Documents of a JSON store file, with the same rules the JSON persistence applies when it
 * loads one: `{ documents: [...] }` or a bare array; the document key is its id field; a
 * document without a (string, non-empty) id is ignored; with a repeated id the last wins.
 * @param {string} raw
 * @param {string} idField
 * @returns {{ documents: Map<string, any>, ignored: number, duplicates: number }}
 */
export function parseJsonStore(raw, idField) {
  /** @type {Map<string, any>} */
  const documents = new Map();
  let ignored = 0;
  let duplicates = 0;
  if (raw.trim() === '') return { documents, ignored, duplicates };
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.documents) ? parsed.documents : [];
  for (const document of list) {
    const id = document?.[idField];
    if (typeof id !== 'string' || id.length === 0) {
      ignored += 1;
      continue;
    }
    if (documents.has(id)) duplicates += 1;
    documents.set(id, document);
  }
  return { documents, ignored, duplicates };
}

/**
 * Moves the data of the JSON persistence (`<directory>/*.json`) into SQLite, once.
 *
 * - The decision is stored in the database itself (`meta.json_import`), so it is idempotent:
 *   restarts never import twice and never duplicate records.
 * - Everything is validated and the originals are copied to `db-backup-<date>` BEFORE touching
 *   the database. The JSON files are never modified or deleted.
 * - The import and its verification (counts and every document compared with its source) run in
 *   ONE transaction that also writes the "done" marker: either all of it is committed or none.
 *   A failure leaves the database without the marker and the JSON files untouched; the caller
 *   must stop (never run on partly migrated data).
 * - A database that already holds data without the marker is never overwritten.
 *
 * @param {{
 *   database: import('./SqliteDatabase.js').SqliteDatabase,
 *   jsonDirectory: string,
 *   clock: import('../../../application/ports/ClockPort.js').ClockPort,
 *   logger: { info: Function, warn: Function },
 * }} options
 * @returns {Promise<{ status: 'already-done' | 'no-json' | 'skipped-existing-data' | 'migrated', counts?: Record<string, number>, backupDirectory?: string }>}
 */
export async function migrateJsonToSqlite({ database, jsonDirectory, clock, logger }) {
  const marker = database.getMeta('json_import');
  if (marker) {
    await warnIfJsonChanged({ database, jsonDirectory, logger });
    return { status: 'already-done' };
  }

  /** @type {{ collection: typeof COLLECTIONS[number], path: string, size: number, mtimeMs: number }[]} */
  const present = [];
  for (const collection of COLLECTIONS) {
    const path = join(jsonDirectory, collection.file);
    try {
      const info = await stat(path);
      if (info.isFile()) present.push({ collection, path, size: info.size, mtimeMs: info.mtimeMs });
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw failed(`cannot read ${collection.file}`, { cause: String(error) });
    }
  }
  if (present.length === 0) {
    database.setMeta('json_import', 'none');
    return { status: 'no-json' };
  }
  if (database.hasData()) {
    logger.warn({ jsonDirectory }, 'SQLite database already has data: JSON files are NOT imported (they are left untouched)');
    database.setMeta('json_import', 'skipped-existing-data');
    return { status: 'skipped-existing-data' };
  }

  // 1. Read and validate everything. No side effects yet.
  const loaded = [];
  for (const { collection, path, size, mtimeMs } of present) {
    let result;
    try {
      result = parseJsonStore(await readFile(path, 'utf8'), collection.idField);
    } catch (error) {
      throw failed(`${collection.file} is not valid JSON`, { file: collection.file, cause: String(error) });
    }
    if (result.ignored > 0 || result.duplicates > 0) {
      logger.warn({ file: collection.file, ignoredWithoutId: result.ignored, duplicateIds: result.duplicates }, 'JSON store has records the JSON persistence already ignored or overwrote');
    }
    loaded.push({ collection, size, mtimeMs, ...result });
  }

  // 2. Safety copy of the originals (a sibling folder, one per migration).
  const backupDirectory = await copyOriginals({ present, jsonDirectory, now: clock.now() });

  // 3. Import + verification + marker, all or nothing.
  /** @type {Record<string, number>} */
  const counts = {};
  database.transaction(() => {
    for (const { collection, documents } of loaded) {
      const insert = database.prepare(`INSERT INTO ${collection.name}(id, data) VALUES(?, ?)`);
      for (const [id, document] of documents) insert.run(id, JSON.stringify(document));
    }
    for (const { collection, documents } of loaded) {
      const rows = /** @type {{ id: string, data: string }[]} */ (database.prepare(`SELECT id, data FROM ${collection.name}`).all());
      if (rows.length !== documents.size) throw failed(`${collection.name}: ${rows.length} rows stored, ${documents.size} expected`);
      for (const row of rows) {
        if (!documents.has(row.id) || row.data !== JSON.stringify(documents.get(row.id))) throw failed(`${collection.name}: document "${row.id}" differs from its source`);
      }
      counts[collection.name] = rows.length;
    }
    database.setMeta('json_import_at', clock.now().toISOString());
    database.setMeta('json_import_backup', backupDirectory);
    database.setMeta('json_import_files', JSON.stringify(Object.fromEntries(loaded.map(({ collection, size, mtimeMs }) => [collection.file, { size, mtimeMs }]))));
    database.setMeta('json_import', 'done');
  });
  const problems = database.integrityProblems();
  if (problems.length > 0) throw failed('SQLite integrity check failed after the import', { problems });
  logger.info({ counts, backupDirectory }, 'JSON data migrated to SQLite (original files kept)');
  return { status: 'migrated', counts, backupDirectory };
}

/**
 * @param {{ present: { collection: { file: string }, path: string }[], jsonDirectory: string, now: Date }} options
 * @returns {Promise<string>}
 */
async function copyOriginals({ present, jsonDirectory, now }) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const base = join(dirname(jsonDirectory), `db-backup-${stamp}`);
  let directory = base;
  for (let attempt = 2; ; attempt += 1) {
    try {
      await mkdir(directory);
      break;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw failed('cannot create the backup folder', { cause: String(error) });
      directory = `${base}-${attempt}`;
    }
  }
  for (const { collection, path } of present) {
    try {
      await copyFile(path, join(directory, collection.file));
    } catch (error) {
      throw failed(`cannot back up ${collection.file}`, { cause: String(error) });
    }
  }
  return directory;
}

/**
 * The JSON files are ignored after the migration. If they changed since (an older version of
 * the application was run on them), say so instead of silently losing that work.
 * @param {{ database: import('./SqliteDatabase.js').SqliteDatabase, jsonDirectory: string, logger: { warn: Function } }} options
 */
async function warnIfJsonChanged({ database, jsonDirectory, logger }) {
  const recorded = database.getMeta('json_import_files');
  if (!recorded) return;
  /** @type {Record<string, { size: number, mtimeMs: number }>} */
  const files = JSON.parse(recorded);
  for (const [file, expected] of Object.entries(files)) {
    try {
      const info = await stat(join(jsonDirectory, file));
      if (info.size !== expected.size || info.mtimeMs !== expected.mtimeMs) {
        logger.warn({ file }, 'JSON file changed after the SQLite migration: it is ignored (SQLite is the data source)');
      }
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error;
    }
  }
}
