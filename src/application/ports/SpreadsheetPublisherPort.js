import { definePort } from './definePort.js';

/**
 * Publishes a small table in an online spreadsheet that other people can read. The app only
 * writes to it: nothing is ever read back, so the spreadsheet is never a source of data.
 *
 * @typedef {Object} SpreadsheetTable
 * @property {readonly string[]} header
 * @property {ReadonlyArray<ReadonlyArray<string | number>>} rows
 *
 * @typedef {Object} SpreadsheetPublisherPort
 * @property {(table: SpreadsheetTable) => Promise<{ url: string }>} publish
 *   Replaces the whole table (creating the spreadsheet the first time) and returns its address.
 *   Throws AppError (LETTER_SHEET_PERMISSIONS, LETTER_SHEET_API_DISABLED, LETTER_SHEET_UNAVAILABLE,
 *   GMAIL_AUTH_ERROR) when it cannot write.
 * @property {() => Promise<string | null>} currentUrl  Address of the spreadsheet, or null while none has been created.
 */
export const SpreadsheetPublisherPort = definePort('SpreadsheetPublisherPort', ['publish', 'currentUrl']);
