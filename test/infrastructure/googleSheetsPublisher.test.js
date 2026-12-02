import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { AppError } from '../../src/domain/errors.js';
import { NullLogger } from '../../src/infrastructure/logging/NullLogger.js';
import { GoogleSheetsPublisher, mapSheetsError } from '../../src/infrastructure/sheets/GoogleSheetsPublisher.js';

const TABLE = { header: ['Nombre', 'Cartas recibidas'], rows: [['=SUMA(1;1)', 2], ['Juan', 0]] };

const googleError = (status, message = 'error') => Object.assign(new Error(message), { response: { status } });

/** Records every call made to the Sheets API; `failUpdate` makes the next update fail. */
class FakeSheets {
  constructor() {
    this.calls = [];
    /** @type {Error | null} */
    this.failUpdate = null;
    let created = 0;
    this.spreadsheets = {
      create: async (request) => {
        created += 1;
        this.calls.push(['create', request]);
        return { data: { spreadsheetId: `sheet-${created}` } };
      },
      values: {
        update: async (request) => {
          this.calls.push(['update', request]);
          if (this.failUpdate) {
            const error = this.failUpdate;
            this.failUpdate = null;
            throw error;
          }
          return {};
        },
        clear: async (request) => {
          this.calls.push(['clear', request]);
          return {};
        },
      },
    };
  }

  of(name) {
    return this.calls.filter(([call]) => call === name).map(([, request]) => request);
  }
}

describe('GoogleSheetsPublisher', () => {
  /** @type {string} */
  let directory;
  /** @type {string} */
  let statePath;
  /** @type {FakeSheets} */
  let sheets;
  /** @type {GoogleSheetsPublisher} */
  let publisher;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'letter-sheet-'));
    statePath = join(directory, 'letter-sheet.json');
    sheets = new FakeSheets();
    publisher = new GoogleSheetsPublisher({ sheets, statePath, logger: new NullLogger() });
  });

  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('creates the spreadsheet the first time and remembers it', async () => {
    assert.equal(await publisher.currentUrl(), null);
    const { url } = await publisher.publish(TABLE);
    assert.equal(url, 'https://docs.google.com/spreadsheets/d/sheet-1/edit');
    assert.equal(await publisher.currentUrl(), url);
    assert.deepEqual(JSON.parse(await readFile(statePath, 'utf8')), { spreadsheetId: 'sheet-1' });
    const [created] = sheets.of('create');
    assert.equal(created.requestBody.properties.title, 'Cartas por participante');
    assert.equal(created.requestBody.sheets[0].properties.gridProperties.frozenRowCount, 1);
  });

  it('writes header and rows as plain values, then clears what is left below', async () => {
    await publisher.publish(TABLE);
    const [update] = sheets.of('update');
    assert.equal(update.valueInputOption, 'RAW');
    assert.equal(update.range, 'Cartas!A1');
    assert.deepEqual(update.requestBody.values, [TABLE.header, ...TABLE.rows]);
    assert.equal(sheets.of('clear')[0].range, 'Cartas!A4:Z');
    assert.deepEqual(sheets.calls.map(([call]) => call), ['create', 'update', 'clear']);
  });

  it('reuses the remembered spreadsheet', async () => {
    await publisher.publish(TABLE);
    await publisher.publish({ ...TABLE, rows: [] });
    assert.equal(sheets.of('create').length, 1);
    assert.equal(sheets.of('update')[1].spreadsheetId, 'sheet-1');
    assert.equal(sheets.of('clear')[1].range, 'Cartas!A2:Z');
  });

  it('creates a new spreadsheet when the remembered one no longer exists', async () => {
    await publisher.publish(TABLE);
    sheets.failUpdate = googleError(404, 'Requested entity was not found.');
    const { url } = await publisher.publish(TABLE);
    assert.equal(url, 'https://docs.google.com/spreadsheets/d/sheet-2/edit');
    assert.equal(sheets.of('create').length, 2);
    assert.deepEqual(JSON.parse(await readFile(statePath, 'utf8')), { spreadsheetId: 'sheet-2' });
  });

  it('creates a new spreadsheet when the file that remembers it is unreadable', async () => {
    await writeFile(statePath, '{not json');
    await publisher.publish(TABLE);
    assert.equal(sheets.of('create').length, 1);
  });

  it('translates Google failures into actionable errors', async () => {
    await publisher.publish(TABLE);
    for (const [status, message, code] of [
      [403, 'Request had insufficient authentication scopes.', 'LETTER_SHEET_PERMISSIONS'],
      [403, 'Google Sheets API has not been used in project 1 before or it is disabled.', 'LETTER_SHEET_API_DISABLED'],
      [401, 'Invalid Credentials', 'GMAIL_AUTH_ERROR'],
    ]) {
      sheets.failUpdate = googleError(status, message);
      await assert.rejects(publisher.publish(TABLE), { code }, message);
    }
  });
});

describe('mapSheetsError', () => {
  it('maps quota, server and network failures to LETTER_SHEET_UNAVAILABLE', () => {
    for (const error of [googleError(429), googleError(503), Object.assign(new Error('x'), { code: 'ECONNRESET' })]) {
      assert.equal(mapSheetsError(error)?.code, 'LETTER_SHEET_UNAVAILABLE');
    }
  });

  it('leaves application errors and unknown failures to the caller', () => {
    assert.equal(mapSheetsError(new AppError('LETTER_SHEET_DISABLED', 409)), null);
    assert.equal(mapSheetsError(googleError(404)), null);
  });
});
