import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { AppError } from '../../../domain/errors.js';
import { COLLECTIONS } from './collections.js';

/** Bump when the schema changes and add the migration step. */
export const SCHEMA_VERSION = 1;

/**
 * One SQLite connection shared by every collection of the application.
 *
 * - Uses the `node:sqlite` module that ships with Node (no native dependency). It is loaded
 *   lazily, so installations that do not use SQLite never load it (or see its warning).
 * - WAL: readers do not block the writer and a crash cannot corrupt the file. The data
 *   folder must be on a local disk (WAL does not work over network shares).
 * - `synchronous=FULL`: every commit reaches the disk. Writes are rare and tiny, so the
 *   extra cost is negligible and the hand-entered data (participants) is never lost.
 * - `busy_timeout`: another process (the `db:purge` / `db:*` tools) waits instead of failing.
 * - The API of `node:sqlite` is synchronous: every call is a few milliseconds at this scale,
 *   but large operations (import, backup) must happen before the server starts listening.
 */
export class SqliteDatabase {
  /** @type {import('node:sqlite').DatabaseSync} */
  #db;
  /** @type {string | null} */
  #filePath;
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  #statements = new Map();
  #inTransaction = false;

  /**
   * @param {import('node:sqlite').DatabaseSync} db
   * @param {string | null} filePath
   */
  constructor(db, filePath) {
    this.#db = db;
    this.#filePath = filePath;
  }

  /**
   * @param {{ filePath?: string | null }} [options]  null → in-memory database (tests, demo).
   * @returns {Promise<SqliteDatabase>}
   */
  static async open({ filePath = null } = {}) {
    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch (cause) {
      throw new AppError('SQLITE_UNAVAILABLE', 500, undefined, { cause: String(cause) });
    }
    if (filePath) await mkdir(dirname(filePath), { recursive: true });
    const db = new DatabaseSync(filePath ?? ':memory:');
    const database = new SqliteDatabase(db, filePath);
    database.#initialize();
    return database;
  }

  get filePath() {
    return this.#filePath;
  }

  #initialize() {
    this.#db.exec('PRAGMA busy_timeout = 5000');
    if (this.#filePath) this.#db.exec('PRAGMA journal_mode = WAL');
    this.#db.exec('PRAGMA synchronous = FULL');
    this.#db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT');
    const stored = this.getMeta('schema_version');
    if (stored !== null && Number(stored) > SCHEMA_VERSION) {
      throw new AppError('SQLITE_SCHEMA_TOO_NEW', 500, undefined, { stored, supported: SCHEMA_VERSION });
    }
    for (const { name } of COLLECTIONS) {
      this.#db.exec(`CREATE TABLE IF NOT EXISTS ${name} (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK (json_valid(data))) STRICT`);
    }
    if (stored === null) this.setMeta('schema_version', String(SCHEMA_VERSION));
  }

  /**
   * @param {string} sql
   * @returns {import('node:sqlite').StatementSync}
   */
  prepare(sql) {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.#db.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  /**
   * Runs `work` in one transaction (all or nothing). Not re-entrant.
   * @template T
   * @param {() => T} work
   * @returns {T}
   */
  transaction(work) {
    if (this.#inTransaction) throw new Error('Nested SQLite transactions are not supported');
    this.#db.exec('BEGIN IMMEDIATE');
    this.#inTransaction = true;
    try {
      const result = work();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    } finally {
      this.#inTransaction = false;
    }
  }

  /** @param {string} key @returns {string | null} */
  getMeta(key) {
    const row = /** @type {{ value: string } | undefined} */ (this.prepare('SELECT value FROM meta WHERE key = ?').get(key));
    return row ? row.value : null;
  }

  /** @param {string} key @param {string} value */
  setMeta(key, value) {
    this.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /** Number of documents in every collection. @returns {Record<string, number>} */
  counts() {
    return Object.fromEntries(
      COLLECTIONS.map(({ name }) => [name, Number(/** @type {{ c: number }} */ (this.prepare(`SELECT count(*) AS c FROM ${name}`).get()).c)]),
    );
  }

  /** @returns {boolean} */
  hasData() {
    return Object.values(this.counts()).some((count) => count > 0);
  }

  /** @returns {string[]} Problems found by SQLite (empty when the file is healthy). */
  integrityProblems() {
    const rows = /** @type {{ integrity_check: string }[]} */ (this.#db.prepare('PRAGMA integrity_check').all());
    return rows.map((row) => row.integrity_check).filter((line) => line !== 'ok');
  }

  /**
   * Consistent copy of the whole database into a new file, safe while the application is
   * using it (never copy the .sqlite file by hand: it may be mid-write, and WAL keeps
   * recent changes in a separate file).
   * @param {string} destination  Must not exist.
   */
  backupTo(destination) {
    this.#db.exec(`VACUUM INTO '${destination.replace(/'/g, "''")}'`);
  }

  close() {
    this.#statements.clear();
    if (this.#filePath) this.#db.exec('PRAGMA optimize');
    this.#db.close();
  }
}
