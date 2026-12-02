import { GoogleSheetsPublisher } from './GoogleSheetsPublisher.js';
import { createSheetsClient } from './sheetsClient.js';

/**
 * Builds the letter counts publisher on the already authorized Google client.
 * @param {{
 *   auth: import('google-auth-library').OAuth2Client,
 *   config: import('../../composition/config.js').AppConfig,
 *   logger: import('../../application/ports/LoggerPort.js').LoggerPort,
 * }} context
 */
export function createSheetsPublisher({ auth, config, logger }) {
  return new GoogleSheetsPublisher({ sheets: createSheetsClient(auth), statePath: config.letterSheet.statePath, logger });
}
