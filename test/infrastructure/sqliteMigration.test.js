import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { createJsonPersistence } from '../../src/infrastructure/persistence/json/createJsonPersistence.js';
import { migrateJsonToSqlite } from '../../src/infrastructure/persistence/sqlite/migrateJsonToSqlite.js';
import { createSqlitePersistence } from '../../src/infrastructure/persistence/sqlite/createSqlitePersistence.js';
import { SqliteDatabase } from '../../src/infrastructure/persistence/sqlite/SqliteDatabase.js';
import { SqliteDocumentStore } from '../../src/infrastructure/persistence/sqlite/SqliteDocumentStore.js';
import { FakeClock } from '../helpers/applicationFakes.js';
import { assignedTo, makeLetter } from '../helpers/domainFixtures.js';

let root;
let clock;
let warnings;
const logger = () => ({ info() {}, warn: (...args) => warnings.push(args) });
const jsonDir = () => join(root, 'db');
const sqliteFile = () => join(root, 'retreat.sqlite');
const open = () => createSqlitePersistence({ filePath: sqliteFile(), jsonDirectory: jsonDir(), clock, logger: logger() });

/** An existing installation: letters and print status written by the JSON persistence. */
async function seedJson() {
  const json = createJsonPersistence({ directory: jsonDir(), clock });
  await json.letterStore.upsertMany([
    makeLetter({ messageId: 'm1', subject: 'Carta para José — ¡ánimo! 😀', cleanBody: 'Querida familia,\nçñ áéíóú', assignment: assignedTo(['juan-perez']) }),
    makeLetter({ messageId: 'm2', subject: 'Otra', receivedAt: new Date('2026-11-21T10:00:00Z') }),
  ]);
  await json.letterStore.markSeen({ messageIds: ['m1'] });
  return json;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'retreat-sqlite-'));
  clock = new FakeClock();
  warnings = [];
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('JSON → SQLite migration', () => {
  it('imports an existing installation, keeps the originals and keeps a backup copy', async () => {
    const json = await seedJson();
    const before = await json.letterStore.findAll();
    const original = await readFile(join(jsonDir(), 'letters.json'), 'utf8');

    const sqlite = await open();
    const after = await sqlite.letterStore.findAll();
    assert.deepEqual(after, before, 'same letters, same fields and types');
    assert.equal(sqlite.database.getMeta('json_import'), 'done');
    assert.equal(await readFile(join(jsonDir(), 'letters.json'), 'utf8'), original, 'the JSON file is untouched');
    const backups = (await readdir(root)).filter((name) => name.startsWith('db-backup-'));
    assert.equal(backups.length, 1);
    assert.equal(await readFile(join(root, backups[0], 'letters.json'), 'utf8'), original);
    await sqlite.close();
  });

  it('is idempotent: restarting never imports twice, and changes survive restarts', async () => {
    await seedJson();
    const first = await open();
    await first.letterStore.markSeen({ messageIds: ['m2'] });
    await first.close();

    const second = await open();
    assert.equal((await second.letterStore.findAll()).length, 2);
    assert.equal((await second.letterStore.findById('m2')).seenByStaff, true);
    assert.deepEqual(second.database.counts().letters, 2);
    assert.equal((await readdir(root)).filter((name) => name.startsWith('db-backup-')).length, 1, 'no second backup');
    await second.close();
  });

  it('starts empty on a new installation and with empty JSON files', async () => {
    const fresh = await open();
    assert.equal(fresh.database.getMeta('json_import'), 'none');
    await fresh.close();
    await rm(sqliteFile(), { force: true });
    await mkdir(jsonDir(), { recursive: true });
    await writeFile(join(jsonDir(), 'letters.json'), '');
    await writeFile(join(jsonDir(), 'retreats.json'), JSON.stringify({ version: 1, documents: [] }));
    const empty = await open();
    assert.equal(empty.database.getMeta('json_import'), 'done');
    assert.equal((await empty.letterStore.findAll()).length, 0);
    await empty.close();
  });

  it('treats duplicates and records without id as the JSON persistence did, and reports them', async () => {
    await mkdir(jsonDir(), { recursive: true });
    await writeFile(
      join(jsonDir(), 'print_status.json'),
      JSON.stringify({ version: 1, documents: [{ participantId: 'a', n: 1 }, { n: 2 }, { participantId: 'a', n: 3 }, { participantId: '' }] }),
    );
    const sqlite = await open();
    assert.equal(sqlite.database.counts().print_status, 1);
    const stored = await sqlite.database.prepare("SELECT data FROM print_status WHERE id = 'a'").get();
    assert.equal(JSON.parse(stored.data).n, 3, 'the last duplicate wins');
    assert.equal(warnings.length, 1);
    await sqlite.close();
  });

  it('refuses invalid JSON, leaves a recoverable state, and works once the file is fixed', async () => {
    await seedJson();
    await writeFile(join(jsonDir(), 'retreats.json'), '{ "documents": [ {oops');
    await assert.rejects(open(), { code: 'PERSISTENCE_MIGRATION_FAILED' });
    const database = await SqliteDatabase.open({ filePath: sqliteFile() });
    assert.equal(database.getMeta('json_import'), null, 'not marked as migrated');
    assert.equal(database.hasData(), false, 'nothing partially imported');
    database.close();
    assert.deepEqual(JSON.parse(await readFile(join(jsonDir(), 'letters.json'), 'utf8')).documents.length, 2, 'originals intact');

    await writeFile(join(jsonDir(), 'retreats.json'), JSON.stringify({ version: 1, documents: [] }));
    const sqlite = await open();
    assert.equal((await sqlite.letterStore.findAll()).length, 2);
    await sqlite.close();
  });

  it('rolls everything back when the import is interrupted before it is marked as done', async () => {
    await seedJson();
    const database = await SqliteDatabase.open({ filePath: sqliteFile() });
    const setMeta = database.setMeta.bind(database);
    database.setMeta = (key, value) => {
      if (key === 'json_import' && value === 'done') throw new Error('interrupted');
      setMeta(key, value);
    };
    await assert.rejects(migrateJsonToSqlite({ database, jsonDirectory: jsonDir(), clock, logger: logger() }), /interrupted/);
    assert.equal(database.hasData(), false);
    assert.equal(database.getMeta('json_import'), null);
    database.setMeta = setMeta;
    // The next start imports everything.
    assert.equal((await migrateJsonToSqlite({ database, jsonDirectory: jsonDir(), clock, logger: logger() })).status, 'migrated');
    assert.equal(database.counts().letters, 2);
    database.close();
  });

  it('never overwrites a database that already has data', async () => {
    const database = await SqliteDatabase.open({ filePath: sqliteFile() });
    database.prepare("INSERT INTO print_status(id, data) VALUES('x', '{\"participantId\":\"x\"}')").run();
    database.close();
    await seedJson();
    const sqlite = await open();
    assert.equal(sqlite.database.getMeta('json_import'), 'skipped-existing-data');
    assert.equal(sqlite.database.counts().letters, 0);
    assert.equal(sqlite.database.counts().print_status, 1);
    assert.equal(warnings.length, 1);
    await sqlite.close();
  });

  it('warns when a JSON file changes after the migration (an older version was run on it)', async () => {
    await seedJson();
    const first = await open();
    await first.close();
    const json = createJsonPersistence({ directory: jsonDir(), clock });
    await json.letterStore.markSeen({ messageIds: ['m2'] });
    const second = await open();
    assert.equal(warnings.length, 1);
    await second.close();
  });
});

describe('SqliteDocumentStore', () => {
  it('stores only what changed, rolls back failed writes and refuses in-place mutation', async () => {
    const database = await SqliteDatabase.open();
    const store = new SqliteDocumentStore({ database, collection: 'print_status' });
    await store.write((documents) => documents.set('a', { participantId: 'a', nested: { list: [1, 2] } }));
    await assert.rejects(store.write((documents) => {
      documents.set('b', { participantId: 'b' });
      throw new Error('boom');
    }), /boom/);
    assert.equal(database.counts().print_status, 1, 'the failed write stored nothing');
    assert.equal(await store.read((documents) => documents.has('b')), false);

    await store.read((documents) => {
      assert.throws(() => { documents.get('a').nested.list.push(3); }, TypeError, 'stored documents are frozen');
    });
    await store.write((documents) => documents.delete('a'));
    assert.equal(database.counts().print_status, 0);

    const other = new SqliteDocumentStore({ database, collection: 'print_status' });
    assert.equal(await other.read((documents) => documents.size), 0);
    assert.throws(() => new SqliteDocumentStore({ database, collection: 'x; DROP TABLE meta' }), /Unknown SQLite collection/);
    database.close();
  });

  it('makes a consistent backup copy that opens and passes the integrity check', async () => {
    await seedJson();
    const sqlite = await open();
    const copy = join(root, 'copy.sqlite');
    sqlite.database.backupTo(copy);
    await sqlite.close();
    const restored = await SqliteDatabase.open({ filePath: copy });
    assert.equal(restored.counts().letters, 2);
    assert.deepEqual(restored.integrityProblems(), []);
    restored.close();
  });
});
