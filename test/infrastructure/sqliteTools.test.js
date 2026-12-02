import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { backupDatabase, exportToJson, restoreDatabase } from '../../src/infrastructure/maintenance/sqliteTools.js';
import { createJsonPersistence } from '../../src/infrastructure/persistence/json/createJsonPersistence.js';
import { createSqlitePersistence } from '../../src/infrastructure/persistence/sqlite/createSqlitePersistence.js';
import { SqliteDatabase } from '../../src/infrastructure/persistence/sqlite/SqliteDatabase.js';
import { FakeClock } from '../helpers/applicationFakes.js';
import { makeLetter } from '../helpers/domainFixtures.js';

let root;
const clock = new FakeClock();
const quiet = { info() {}, warn() {} };
const dbFile = () => join(root, 'retreat.sqlite');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'retreat-tools-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function withLetters(count) {
  const persistence = await createSqlitePersistence({ filePath: dbFile(), jsonDirectory: join(root, 'db'), clock, logger: quiet });
  await persistence.letterStore.upsertMany(Array.from({ length: count }, (_, i) => makeLetter({ messageId: `m${i}` })));
  return persistence;
}

describe('SQLite tools', () => {
  it('backs up while the database is open and refuses to overwrite a file', async () => {
    const persistence = await withLetters(3);
    const copy = join(root, 'copy.sqlite');
    await backupDatabase(persistence.database, copy);
    await assert.rejects(backupDatabase(persistence.database, copy), { code: 'VALIDATION_ERROR' });
    await persistence.close();
    const restored = await SqliteDatabase.open({ filePath: copy });
    assert.equal(restored.counts().letters, 3);
    restored.close();
  });

  it('exports the JSON stores format, which the JSON persistence can read back', async () => {
    const persistence = await withLetters(2);
    const directory = join(root, 'export');
    const counts = await exportToJson(persistence.database, directory);
    assert.equal(counts.letters, 2);
    const parsed = JSON.parse(await readFile(join(directory, 'letters.json'), 'utf8'));
    assert.equal(parsed.version, 1);
    const json = createJsonPersistence({ directory, clock });
    assert.deepEqual((await json.letterStore.findAll()).map((l) => l.messageId).sort(), ['m0', 'm1']);
    await persistence.close();
  });

  it('restores a valid copy after saving the current database', async () => {
    const original = await withLetters(2);
    const copy = join(root, 'good.sqlite');
    await backupDatabase(original.database, copy);
    await original.letterStore.upsertMany([makeLetter({ messageId: 'extra' })]);
    await original.close();

    const safetyCopy = join(root, 'before.sqlite');
    await restoreDatabase({ source: copy, target: dbFile(), safetyCopy });
    const restored = await SqliteDatabase.open({ filePath: dbFile() });
    assert.equal(restored.counts().letters, 2, 'back to the copy');
    restored.close();
    const saved = await SqliteDatabase.open({ filePath: safetyCopy });
    assert.equal(saved.counts().letters, 3, 'the state before restoring was kept');
    saved.close();
  });

  it('refuses invalid files and leaves the current database untouched', async () => {
    const current = await withLetters(2);
    await current.close();
    const notSqlite = join(root, 'junk.sqlite');
    await writeFile(notSqlite, 'this is not a database');
    const foreign = join(root, 'foreign.sqlite');
    const { DatabaseSync } = await import('node:sqlite');
    const other = new DatabaseSync(foreign);
    other.exec('CREATE TABLE unrelated (x)');
    other.close();
    const tooNew = join(root, 'new.sqlite');
    const database = await SqliteDatabase.open({ filePath: tooNew });
    database.setMeta('schema_version', '999');
    database.close();

    for (const source of [notSqlite, foreign, tooNew, join(root, 'missing.sqlite')]) {
      await assert.rejects(restoreDatabase({ source, target: dbFile(), safetyCopy: join(root, 'x.sqlite') }), { code: 'PERSISTENCE_RESTORE_FAILED' }, source);
    }
    const after = await SqliteDatabase.open({ filePath: dbFile() });
    assert.equal(after.counts().letters, 2);
    after.close();
  });
});
