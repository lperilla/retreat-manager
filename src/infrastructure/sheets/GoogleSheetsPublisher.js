import { readFile } from 'node:fs/promises';

import { AppError } from '../../domain/errors.js';
import { mapGmailError } from '../gmail/gmailErrors.js';
import { writeTokenFile } from '../gmail/oauthClient.js';
import { httpStatusOf, withRetry } from '../gmail/retry.js';

const SERVICE_DISABLED = /has not been used|is disabled|SERVICE_DISABLED/i;

/**
 * Translates Google Sheets failures into AppErrors with an actionable Spanish message. The
 * token is shared with Gmail, so a rejected authentication keeps its Gmail error.
 * @param {unknown} error
 * @returns {AppError | null}  Null for errors the caller handles itself (e.g. 404).
 */
export function mapSheetsError(error) {
  if (error instanceof AppError) return null;
  const status = httpStatusOf(error);
  if (status === 403) {
    const cause = String(/** @type {any} */ (error)?.message ?? '');
    return SERVICE_DISABLED.test(cause)
      ? new AppError('LETTER_SHEET_API_DISABLED', 403, undefined, { cause })
      : new AppError('LETTER_SHEET_PERMISSIONS', 403, undefined, { cause });
  }
  const mapped = mapGmailError(error);
  return mapped?.code === 'GMAIL_UNAVAILABLE' ? new AppError('LETTER_SHEET_UNAVAILABLE', 503, undefined, mapped.details) : mapped;
}

/**
 * @param {string} spreadsheetId
 * @returns {string}
 */
const urlOf = (spreadsheetId) => `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

/**
 * Writes the table in a Google Sheet that this app creates in the authorized Drive (so the
 * narrow `drive.file` scope is enough). The sheet's id is remembered in `statePath`; if the
 * sheet was deleted in Drive, a new one is created. The table is written with RAW values, so
 * a name starting with "=" is text, never a formula.
 */
export class GoogleSheetsPublisher {
  #sheets;
  #statePath;
  #title;
  #tabName;
  #logger;

  /**
   * @param {{
   *   sheets: any,
   *   statePath: string,
   *   logger: import('../../application/ports/LoggerPort.js').LoggerPort,
   *   title?: string,
   *   tabName?: string,
   * }} options
   */
  constructor({ sheets, statePath, logger, title = 'Cartas por participante', tabName = 'Cartas' }) {
    this.#sheets = sheets;
    this.#statePath = statePath;
    this.#logger = logger;
    this.#title = title;
    this.#tabName = tabName;
  }

  async currentUrl() {
    const id = await this.#storedId();
    return id ? urlOf(id) : null;
  }

  /** @param {import('../../application/ports/SpreadsheetPublisherPort.js').SpreadsheetTable} table */
  async publish(table) {
    try {
      return await this.#publish(table);
    } catch (error) {
      throw mapSheetsError(error) ?? error;
    }
  }

  /** @param {import('../../application/ports/SpreadsheetPublisherPort.js').SpreadsheetTable} table */
  async #publish(table) {
    const stored = await this.#storedId();
    if (stored) {
      try {
        await this.#write(stored, table);
        return { url: urlOf(stored) };
      } catch (error) {
        if (httpStatusOf(error) !== 404) throw error;
        this.#logger.warn('The letter counts spreadsheet no longer exists in Drive; creating a new one');
      }
    }
    const id = await this.#create();
    await this.#write(id, table);
    return { url: urlOf(id) };
  }

  /** @returns {Promise<string | null>} */
  async #storedId() {
    try {
      const { spreadsheetId } = JSON.parse(await readFile(this.#statePath, 'utf8'));
      return typeof spreadsheetId === 'string' && spreadsheetId ? spreadsheetId : null;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
      this.#logger.warn('The file that remembers the letter counts spreadsheet is unreadable; a new spreadsheet will be created');
      return null;
    }
  }

  /** @returns {Promise<string>} */
  async #create() {
    const { data } = await withRetry(() =>
      this.#sheets.spreadsheets.create({
        requestBody: {
          properties: { title: this.#title, locale: 'es_ES' },
          sheets: [{ properties: { title: this.#tabName, gridProperties: { frozenRowCount: 1 } } }],
        },
      }),
    );
    const spreadsheetId = String(data.spreadsheetId);
    await writeTokenFile(this.#statePath, { spreadsheetId });
    this.#logger.info('Letter counts spreadsheet created in Drive');
    return spreadsheetId;
  }

  /**
   * New values first, then the rows below them are cleared (participants removed since the last
   * publication): readers never see an empty table in between.
   * @param {string} spreadsheetId
   * @param {import('../../application/ports/SpreadsheetPublisherPort.js').SpreadsheetTable} table
   */
  async #write(spreadsheetId, { header, rows }) {
    const values = [header, ...rows].map((row) => [...row]);
    await withRetry(() =>
      this.#sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${this.#tabName}!A1`,
        valueInputOption: 'RAW',
        requestBody: { values },
      }),
    );
    await withRetry(() => this.#sheets.spreadsheets.values.clear({ spreadsheetId, range: `${this.#tabName}!A${values.length + 1}:Z` }));
  }
}
