/**
 * Google Sheets client (`@googleapis/sheets`). Loaded only when the letter counts spreadsheet
 * is enabled. This is the single place that knows that package.
 */
import { sheets } from '@googleapis/sheets';

/**
 * @param {import('google-auth-library').OAuth2Client} client
 */
export function createSheetsClient(client) {
  return sheets({ version: 'v4', auth: client });
}
