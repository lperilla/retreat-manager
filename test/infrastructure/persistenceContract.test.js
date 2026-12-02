import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createJsonPersistence } from '../../src/infrastructure/persistence/json/createJsonPersistence.js';
import { createSqlitePersistence } from '../../src/infrastructure/persistence/sqlite/createSqlitePersistence.js';
import { definePersistenceContract } from '../helpers/persistenceContract.js';

definePersistenceContract('in-memory', async (clock) => ({
  clock,
  persistence: createJsonPersistence({ directory: null, clock }),
}));

definePersistenceContract('json files', async (clock) => {
  const directory = await mkdtemp(join(tmpdir(), 'retreat-contract-'));
  return {
    clock,
    persistence: createJsonPersistence({ directory, clock }),
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
});

const QUIET = { info() {}, warn() {} };

definePersistenceContract('sqlite (in memory)', async (clock) => ({
  clock,
  persistence: await createSqlitePersistence({ filePath: null, clock, logger: QUIET }),
}));

definePersistenceContract('sqlite file', async (clock) => {
  const directory = await mkdtemp(join(tmpdir(), 'retreat-contract-sqlite-'));
  const persistence = await createSqlitePersistence({ filePath: join(directory, 'retreat.sqlite'), jsonDirectory: join(directory, 'db'), clock, logger: QUIET });
  return {
    clock,
    persistence,
    cleanup: async () => {
      await persistence.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
});
