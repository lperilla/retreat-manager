/**
 * Formatting helpers shared by the export renderers (es-ES, configured time zone).
 */
import { LOCALE } from '../../domain/constants.js';

/** @type {Map<string, Intl.DateTimeFormat>} */
const dateFormatters = new Map();

/**
 * "jueves, 19 de noviembre de 2026, 23:50"
 * @param {Date} date
 * @param {string} timeZone
 * @returns {string}
 */
export function formatDateTime(date, timeZone) {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, { timeZone, dateStyle: 'full', timeStyle: 'short' });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter.format(date);
}

const dayFormatter = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric' });
const monthFormatter = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', month: 'long' });

/** @param {string} dateKey YYYY-MM-DD @returns {{ day: string, month: string, year: string }} */
function dateParts(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return { day: dayFormatter.format(date), month: monthFormatter.format(date), year: String(year) };
}

/**
 * Dates of the retreat in Spanish, as short as the range allows:
 * "12 al 14 de marzo de 2026", "28 de febrero al 2 de marzo de 2026", "12 de marzo de 2026".
 * @param {string | null | undefined} startDate  YYYY-MM-DD.
 * @param {string | null | undefined} endDate    YYYY-MM-DD, inclusive.
 * @returns {string | null}  null when the retreat has no dates.
 */
export function formatDateRange(startDate, endDate) {
  const from = startDate ?? endDate;
  const to = endDate ?? startDate;
  if (!from || !to) return null;
  const a = dateParts(from);
  if (from === to) return `${a.day} de ${a.month} de ${a.year}`;
  const b = dateParts(to);
  if (a.year !== b.year) return `${a.day} de ${a.month} de ${a.year} al ${b.day} de ${b.month} de ${b.year}`;
  if (a.month !== b.month) return `${a.day} de ${a.month} al ${b.day} de ${b.month} de ${b.year}`;
  return `${a.day} al ${b.day} de ${b.month} de ${b.year}`;
}

const numberFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });

/**
 * "480 KB", "1,8 MB"
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${numberFormatter.format(value)} ${units[unit]}`;
}

/**
 * "1 carta" / "3 cartas"
 * @param {number} count
 * @returns {string}
 */
export function lettersLabel(count) {
  return count === 1 ? '1 carta' : `${count} cartas`;
}

/**
 * Escapes text for HTML element content and attribute values.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
