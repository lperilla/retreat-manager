/**
 * `npm run db:tools -- <command>`: backup, restore and JSON export of the SQLite database
 * (PERSISTENCE=sqlite). Run it with the application STOPPED when restoring.
 *
 *   backup [file]       consistent copy of the database (default: <DATA_DIR>/backups/…)
 *   export-json [dir]   writes the data in the JSON stores format (default: <DATA_DIR>/export-json-…)
 *   restore <file>      validates the copy, saves the current database to <DATA_DIR>/backups and restores
 *
 * Options: --yes  skip the confirmation of `restore`.
 */
import { createInterface } from 'node:readline/promises';
import { join, resolve } from 'node:path';

import { describeError } from '../application/services/errorDescription.js';
import { backupDatabase, exportToJson, restoreDatabase } from '../infrastructure/maintenance/sqliteTools.js';
import { DATABASE_FILE } from '../infrastructure/persistence/sqlite/collections.js';
import { SqliteDatabase } from '../infrastructure/persistence/sqlite/SqliteDatabase.js';
import { loadEnvironment } from './bootstrap.js';

/** @param {string} text */
const say = (text) => process.stdout.write(`${text}\n`);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

async function main() {
  const [command, argument, ...rest] = process.argv.slice(2).filter((arg) => arg !== '--yes');
  const yes = process.argv.includes('--yes');
  if (!['backup', 'export-json', 'restore'].includes(command) || rest.length > 0) {
    throw new Error('Usage: npm run db:tools -- backup [file] | export-json [dir] | restore <file> [--yes]');
  }
  const config = loadEnvironment();
  if (config.persistence !== 'sqlite') throw new Error(`These tools need PERSISTENCE=sqlite (it is "${config.persistence}").`);
  const databaseFile = join(config.dataDir, DATABASE_FILE);
  const backups = join(config.dataDir, 'backups');

  if (command === 'restore') {
    if (!argument) throw new Error('restore needs the backup file.');
    say(`This replaces ${databaseFile} with ${resolve(argument)}.`);
    say('Make sure the application is stopped. The current database is saved first.');
    if (!yes) {
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await prompt.question('Type RESTORE to continue: ');
      prompt.close();
      if (answer.trim() !== 'RESTORE') {
        say('Cancelled. Nothing was changed.');
        return;
      }
    }
    const safetyCopy = join(backups, `before-restore-${stamp()}.sqlite`);
    const { mkdir } = await import('node:fs/promises');
    await mkdir(backups, { recursive: true });
    await restoreDatabase({ source: resolve(argument), target: databaseFile, safetyCopy });
    say(`Restored. The previous database was saved to ${safetyCopy}`);
    return;
  }

  const database = await SqliteDatabase.open({ filePath: databaseFile });
  try {
    if (database.getMeta('json_import') === null) {
      throw new Error('The database has not been initialised yet. Start the application once (it imports the JSON data of earlier versions) and run this again.');
    }
    if (command === 'backup') {
      const destination = resolve(argument ?? join(backups, `retreat-${stamp()}.sqlite`));
      const { mkdir } = await import('node:fs/promises');
      await mkdir(join(destination, '..'), { recursive: true });
      await backupDatabase(database, destination);
      say(`Backup written and verified: ${destination}`);
    } else {
      const directory = resolve(argument ?? join(config.dataDir, `export-json-${stamp()}`));
      const counts = await exportToJson(database, directory);
      say(`Exported to ${directory}: ${Object.entries(counts).map(([name, n]) => `${name}=${n}`).join(', ')}`);
    }
  } finally {
    database.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${describeError(error)}\n`);
  process.exitCode = 1;
});
