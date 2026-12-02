import { COLLECTION_NAMES } from './collections.js';

/**
 * Document collection kept in memory (like `JsonDocumentStore`) and persisted in a SQLite
 * table `(id, data JSON)`. Same `read` / `write` contract, so the repositories do not change.
 *
 * - Reads are served from memory (loaded once on first use).
 * - A write runs the mutation on a copy of the collection and stores only what changed
 *   (inserted, replaced or removed documents) in ONE SQLite transaction, instead of rewriting
 *   the whole collection. The live collection is replaced only after the commit.
 * - Writes are serialized through a promise queue.
 * - Changed documents are detected by identity: callers must `set` new objects and never
 *   mutate stored ones. Stored documents are therefore deep-frozen: an in-place mutation
 *   throws instead of being silently lost.
 *
 * Single process: another process writing to the same database is not seen until restart.
 */
export class SqliteDocumentStore {
  #database;
  #collection;
  /** @type {Map<string, Record<string, any>> | null} */
  #documents = null;
  /** @type {Promise<unknown>} */
  #queue = Promise.resolve();

  /**
   * @param {{ database: import('./SqliteDatabase.js').SqliteDatabase, collection: string }} options
   */
  constructor({ database, collection }) {
    if (!COLLECTION_NAMES.has(collection)) throw new Error(`Unknown SQLite collection "${collection}"`);
    this.#database = database;
    this.#collection = collection;
  }

  /** @returns {Map<string, Record<string, any>>} */
  #ensureLoaded() {
    if (this.#documents) return this.#documents;
    /** @type {Map<string, Record<string, any>>} */
    const documents = new Map();
    const rows = /** @type {{ id: string, data: string }[]} */ (this.#database.prepare(`SELECT id, data FROM ${this.#collection}`).all());
    for (const row of rows) documents.set(row.id, deepFreeze(JSON.parse(row.data)));
    this.#documents = documents;
    return documents;
  }

  /**
   * @template T
   * @param {(documents: ReadonlyMap<string, Record<string, any>>) => T} reader
   * @returns {Promise<T>}
   */
  async read(reader) {
    return reader(this.#ensureLoaded());
  }

  /**
   * @template T
   * @param {(draft: Map<string, Record<string, any>>) => T} mutation
   * @returns {Promise<T>}
   */
  write(mutation) {
    const run = async () => {
      const current = this.#ensureLoaded();
      const draft = new Map(current);
      const result = mutation(draft);
      const upsert = this.#database.prepare(`INSERT INTO ${this.#collection}(id, data) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`);
      const remove = this.#database.prepare(`DELETE FROM ${this.#collection} WHERE id = ?`);
      /** @type {[string, Record<string, any>][]} */
      const changed = [];
      for (const [id, document] of draft) if (current.get(id) !== document) changed.push([id, document]);
      const removed = [...current.keys()].filter((id) => !draft.has(id));
      if (changed.length > 0 || removed.length > 0) {
        this.#database.transaction(() => {
          for (const [id, document] of changed) upsert.run(id, JSON.stringify(document));
          for (const id of removed) remove.run(id);
        });
        for (const [, document] of changed) deepFreeze(document);
      }
      this.#documents = draft;
      return result;
    };
    const next = this.#queue.then(run, run);
    this.#queue = next.catch(() => {});
    return next;
  }
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
