import { AppError } from '../../domain/errors.js';
import { buildLetterCountsTable } from '../../domain/services/letterCountsTable.js';
import { describeError } from '../services/errorDescription.js';

/**
 * Keeps an online spreadsheet with the letters received and printed per participant, for
 * people who must not have access to the app. One-way and optional: the local database is
 * the source of truth and a failure here never affects the sync that triggered it.
 *
 * The whole table is rewritten each time, but only when it changed since the last publication
 * (no Google call otherwise). Runs are serialized.
 */
export class PublishLetterCountsUseCase {
  #letters;
  #participants;
  #printStatuses;
  #publisher;
  #clock;
  /** @type {Promise<unknown> | null} */
  #running = null;
  /** Serialized table last written by this process (null = unknown, so the next run writes). */
  #lastTable = null;
  /** @type {Date | null} */
  #lastPublishedAt = null;
  /** @type {string | null} */
  #lastError = null;

  /**
   * @param {{
   *   letterStore: import('../ports/LetterStoreRepositoryPort.js').LetterStoreRepositoryPort,
   *   participantRepository: import('../ports/ParticipantRepositoryPort.js').ParticipantRepositoryPort,
   *   printStatusRepository: import('../ports/PrintStatusRepositoryPort.js').PrintStatusRepositoryPort,
   *   publisher: import('../ports/SpreadsheetPublisherPort.js').SpreadsheetPublisherPort | null,
   *   clock: import('../ports/ClockPort.js').ClockPort,
   * }} deps
   */
  constructor({ letterStore, participantRepository, printStatusRepository, publisher, clock }) {
    this.#letters = letterStore;
    this.#participants = participantRepository;
    this.#printStatuses = printStatusRepository;
    this.#publisher = publisher;
    this.#clock = clock;
  }

  get enabled() {
    return this.#publisher !== null;
  }

  /** State for the dashboard: where the spreadsheet is and how the last publication went. */
  async status() {
    return {
      enabled: this.enabled,
      url: this.#publisher ? await this.#publisher.currentUrl() : null,
      lastPublishedAt: this.#lastPublishedAt?.toISOString() ?? null,
      lastError: this.#lastError,
    };
  }

  /**
   * Publishes the current counts (skipped when they have not changed).
   * @returns {Promise<{ published: boolean, rows: number }>}
   */
  async execute() {
    return this.#serialized(async () => this.#publish(await this.#currentTable()));
  }

  /**
   * Empties the table (headers only). Used when the retreat's data is deleted, so the
   * spreadsheet does not keep the participants' names.
   * @returns {Promise<{ published: boolean, rows: number }>}
   */
  async clear() {
    return this.#serialized(async () => this.#publish({ ...(await this.#currentTable()), rows: [] }));
  }

  /**
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  async #serialized(task) {
    while (this.#running) await this.#running.catch(() => {});
    const run = task();
    this.#running = run;
    try {
      return await run;
    } finally {
      this.#running = null;
    }
  }

  async #currentTable() {
    const [participants, letters, printStatuses] = await Promise.all([
      this.#participants.findAll(),
      this.#letters.findAll(),
      this.#printStatuses.findAll(),
    ]);
    return buildLetterCountsTable({ participants, letters, printStatuses });
  }

  /**
   * @param {import('../../domain/services/letterCountsTable.js').LetterCountsTable} table
   */
  async #publish(table) {
    if (!this.#publisher) throw new AppError('LETTER_SHEET_DISABLED', 409);
    const serialized = JSON.stringify(table);
    if (serialized === this.#lastTable) return { published: false, rows: table.rows.length };
    try {
      await this.#publisher.publish(table);
    } catch (error) {
      this.#lastError = describeError(error);
      throw error;
    }
    this.#lastTable = serialized;
    this.#lastPublishedAt = this.#clock.now();
    this.#lastError = null;
    return { published: true, rows: table.rows.length };
  }
}
