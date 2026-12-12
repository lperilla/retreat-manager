import { isNotCounted } from '../../domain/entities/Letter.js';
import { AppError } from '../../domain/errors.js';
import { toZonedDateKey } from '../../domain/services/time.js';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 14;
const MAX_DAYS = 366;

/**
 * @param {string} value
 * @param {string} field
 * @returns {number} UTC midnight of the day key.
 */
function parseDay(value, field) {
  const match = DAY.exec(value);
  const time = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : Number.NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new AppError('VALIDATION_ERROR', 400, undefined, { reason: `${field} must be YYYY-MM-DD` });
  }
  return time;
}

/**
 * Letters received per day (retreat time zone) in an inclusive date range, computed on
 * demand from the stored letters (nothing is persisted). Defaults to the last 14 days.
 */
export class GetLetterStatsUseCase {
  #letters;
  #clock;
  #timeZone;

  /**
   * @param {{
   *   letterStore: import('../ports/LetterStoreRepositoryPort.js').LetterStoreRepositoryPort,
   *   clock: import('../ports/ClockPort.js').ClockPort,
   *   timeZone: string,
   * }} deps
   */
  constructor({ letterStore, clock, timeZone }) {
    this.#letters = letterStore;
    this.#clock = clock;
    this.#timeZone = timeZone;
  }

  /**
   * @param {{ from?: string, to?: string }} [input]  Inclusive days (YYYY-MM-DD).
   * @returns {Promise<{ from: string, to: string, total: number, days: { date: string, count: number }[] }>}
   */
  async execute(input = {}) {
    const today = toZonedDateKey(this.#clock.now(), this.#timeZone);
    const to = input.to || today;
    const toTime = parseDay(to, 'to');
    const from = input.from || new Date(toTime - (DEFAULT_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
    const fromTime = parseDay(from, 'from');
    if (fromTime > toTime) throw new AppError('VALIDATION_ERROR', 400, undefined, { reason: 'from must not be after to' });
    if ((toTime - fromTime) / DAY_MS >= MAX_DAYS) throw new AppError('VALIDATION_ERROR', 400, undefined, { reason: `the range must not exceed ${MAX_DAYS} days` });

    /** @type {Map<string, number>} */
    const counts = new Map();
    for (let time = fromTime; time <= toTime; time += DAY_MS) counts.set(new Date(time).toISOString().slice(0, 10), 0);
    let total = 0;
    for (const letter of await this.#letters.findAll()) {
      if (isNotCounted(letter)) continue;
      const key = toZonedDateKey(letter.receivedAt, this.#timeZone);
      if (!counts.has(key)) continue;
      counts.set(key, /** @type {number} */ (counts.get(key)) + 1);
      total += 1;
    }
    return { from, to, total, days: [...counts].map(([date, count]) => ({ date, count })) };
  }
}
