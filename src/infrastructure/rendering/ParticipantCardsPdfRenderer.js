import qrcode from 'qrcode-generator';

import { AppError } from '../../domain/errors.js';
import { toWinAnsi } from './AttachmentsPdfRenderer.js';
import { formatDateRange } from './format.js';

// pdf-lib and sharp are large: loaded the first time cards are rendered, not at startup.
/** @type {typeof import('pdf-lib')} */
let pdfLib;

// The default converter keeps only the low byte of each character; vCards are UTF-8.
qrcode.stringToBytes = (/** @type {string} */ text) => Array.from(Buffer.from(text, 'utf8'));

const MM = 72 / 25.4;
/** ISO/IEC 7810 ID-1 / CR80 ("bank card"), in PDF points. */
export const CARD_WIDTH = 85.6 * MM;
export const CARD_HEIGHT = 53.98 * MM;
/** Smallest margin kept free on every side of the sheet (printers cannot print to the edge). */
export const MIN_MARGIN = 10 * MM;

export const PAGE_SIZES = Object.freeze({
  A4: /** @type {[number, number]} */ ([210 * MM, 297 * MM]),
  LETTER: /** @type {[number, number]} */ ([215.9 * MM, 279.4 * MM]),
});
export const FLIPS = Object.freeze(['long', 'short']);

const PAD = 10;
const STRIPE = 7;
const HEADER_LOGO_HEIGHT = 28;
const BOTTOM_HEIGHT = 46;
const QR_SIZE = 46;
const DEFAULT_ACCENT = [0.12, 0.23, 0.37];
const TEXT = [0.1, 0.1, 0.12];
const MUTED = [0.4, 0.4, 0.45];
const MARK_LENGTH = 3 * MM;
const MARK_OFFSET = 1.5 * MM;

/**
 * Sheet layout: as many cards as fit inside the printable margins, cards touching each
 * other (a single cut per line) and the grid centred on the sheet.
 * @param {[number, number]} page  Width and height in points.
 * @returns {{ cols: number, rows: number, perPage: number, originX: number, originY: number }}
 *          `originY` is the bottom edge of the grid.
 */
export function computeGrid([width, height]) {
  const cols = Math.floor((width - 2 * MIN_MARGIN) / CARD_WIDTH);
  const rows = Math.floor((height - 2 * MIN_MARGIN) / CARD_HEIGHT);
  return { cols, rows, perPage: cols * rows, originX: (width - cols * CARD_WIDTH) / 2, originY: (height - rows * CARD_HEIGHT) / 2 };
}

/**
 * Position of card number `index` of a sheet (row 0 = top). On the back of a duplex sheet the
 * same card sits where the paper flips to: mirrored across columns when flipped on the long
 * edge, across rows when flipped on the short edge, so both faces line up.
 * @param {{ cols: number, rows: number, originX: number, originY: number }} grid
 * @param {number} index
 * @param {'front' | 'back'} side
 * @param {'long' | 'short'} flip
 * @returns {{ x: number, y: number, row: number, col: number }}
 */
export function slotPosition(grid, index, side, flip) {
  let row = Math.floor(index / grid.cols);
  let col = index % grid.cols;
  if (side === 'back') {
    if (flip === 'long') col = grid.cols - 1 - col;
    else row = grid.rows - 1 - row;
  }
  return { row, col, x: grid.originX + col * CARD_WIDTH, y: grid.originY + (grid.rows - 1 - row) * CARD_HEIGHT };
}

/**
 * @param {string} value
 * @returns {string}
 */
const vCardText = (value) => value.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

/**
 * Contact card for the QR: name and phone only (never medical or any other data).
 * @param {{ givenNames: string, surnames: string, phone: string }} contact
 * @returns {string}
 */
export function buildVCard({ givenNames, surnames, phone }) {
  const given = vCardText(givenNames);
  const family = vCardText(surnames);
  const full = vCardText([givenNames, surnames].filter(Boolean).join(' '));
  const number = phone.replace(/[^\d+]/g, '');
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${family};${given};;;`, `FN:${full}`, `TEL;TYPE=CELL:${number}`, 'END:VCARD'].join('\r\n');
}

/**
 * @typedef {Object} CardData
 * @property {string}      name        Name shown big in the middle.
 * @property {string|null} room
 * @property {string|null} table
 * @property {string[]}    allergies   Allergies and intolerances (empty or absent to hide the box).
 * @property {string|null} givenNames  For the QR.
 * @property {string|null} surnames    For the QR.
 * @property {string|null} phone       The QR is only drawn when there is a phone.
 *
 * @typedef {Object} CardsRetreat
 * @property {string}      name
 * @property {string|null} [organizer]
 * @property {string|null} [startDate] YYYY-MM-DD.
 * @property {string|null} [endDate]   YYYY-MM-DD, inclusive.
 * @property {string|null} [logo]      PNG / JPEG / WebP data URL.
 */

/**
 * Printable PDF of CR80 identification cards: as many cards per sheet as fit (A4 by default),
 * a front and a back page with identical content aligned for duplex printing, discreet cut
 * marks, true scale (print scaling disabled) and duplex hints for the viewer.
 */
export class ParticipantCardsPdfRenderer {
  /**
   * @param {{ retreat: CardsRetreat, cards: CardData[], options?: { pageSize?: string, flip?: string } }} input
   * @returns {Promise<{ buffer: Buffer, pageCount: number, cardsPerPage: number }>}
   */
  async render({ retreat, cards, options = {} }) {
    const pageSize = String(options.pageSize ?? 'A4').toUpperCase();
    const flip = String(options.flip ?? 'long');
    if (!(pageSize in PAGE_SIZES)) throw new AppError('VALIDATION_ERROR', 400, undefined, { field: 'size' });
    if (!FLIPS.includes(flip)) throw new AppError('VALIDATION_ERROR', 400, undefined, { field: 'flip' });
    if (cards.length === 0) throw new AppError('NO_CARDS_TO_PRINT', 400);
    const size = PAGE_SIZES[/** @type {keyof typeof PAGE_SIZES} */ (pageSize)];
    const grid = computeGrid(size);

    pdfLib ??= await import('pdf-lib');
    const { PDFDocument, StandardFonts, Duplex, PrintScaling } = pdfLib;
    const doc = await PDFDocument.create();
    doc.setTitle(`Tarjetas · ${toWinAnsi(retreat.name)}`);
    doc.setCreator('Gestión del retiro');
    const preferences = doc.catalog.getOrCreateViewerPreferences();
    preferences.setPrintScaling(PrintScaling.None);
    preferences.setDuplex(flip === 'long' ? Duplex.DuplexFlipLongEdge : Duplex.DuplexFlipShortEdge);

    const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
    const { image, accent } = await this.#prepareLogo(doc, retreat.logo ?? null);
    const style = { fonts, logo: image, accent: pdfLib.rgb(...accent), retreat };

    for (let start = 0; start < cards.length; start += grid.perPage) {
      const chunk = cards.slice(start, start + grid.perPage);
      for (const side of /** @type {const} */ (['front', 'back'])) {
        const page = doc.addPage(size);
        const used = chunk.map((card, index) => ({ card, ...slotPosition(grid, index, side, /** @type {'long' | 'short'} */ (flip)) }));
        for (const { card, x, y } of used) this.#drawCard(page, x, y, card, style);
        this.#drawCutMarks(page, grid, used);
      }
    }
    return { buffer: Buffer.from(await doc.save()), pageCount: doc.getPageCount(), cardsPerPage: grid.perPage };
  }

  /**
   * Embeds the logo as PNG and takes the retreat colour from it (its dominant colour, darkened
   * when too light to read on white).
   * @param {import('pdf-lib').PDFDocument} doc
   * @param {string | null} dataUrl
   * @returns {Promise<{ image: import('pdf-lib').PDFImage | null, accent: [number, number, number] }>}
   */
  async #prepareLogo(doc, dataUrl) {
    /** @type {[number, number, number]} */
    const fallback = /** @type {[number, number, number]} */ (DEFAULT_ACCENT);
    if (!dataUrl) return { image: null, accent: fallback };
    const { default: sharp } = await import('sharp');
    const source = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    const png = await sharp(source).png().toBuffer();
    const { dominant } = await sharp(source).flatten({ background: '#ffffff' }).stats();
    let [r, g, b] = [dominant.r / 255, dominant.g / 255, dominant.b / 255];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luminance > 0.85) return { image: await doc.embedPng(png), accent: fallback };
    if (luminance > 0.5) [r, g, b] = [r * 0.6, g * 0.6, b * 0.6];
    return { image: await doc.embedPng(png), accent: [r, g, b] };
  }

  /**
   * @param {import('pdf-lib').PDFPage} page
   * @param {number} x
   * @param {number} y
   * @param {CardData} card
   * @param {{ fonts: { regular: import('pdf-lib').PDFFont, bold: import('pdf-lib').PDFFont }, logo: import('pdf-lib').PDFImage | null, accent: import('pdf-lib').Color, retreat: CardsRetreat }} style
   */
  #drawCard(page, x, y, card, style) {
    const { rgb } = pdfLib;
    const { fonts, accent } = style;
    const dark = rgb(...TEXT);
    const muted = rgb(...MUTED);
    page.drawRectangle({ x, y: y + CARD_HEIGHT - STRIPE, width: CARD_WIDTH, height: STRIPE, color: accent });

    // Header: logo and retreat name.
    const headerTop = y + CARD_HEIGHT - STRIPE - 7;
    let textX = x + PAD;
    if (style.logo) {
      const scale = Math.min(HEADER_LOGO_HEIGHT / style.logo.height, 70 / style.logo.width);
      const width = style.logo.width * scale;
      const height = style.logo.height * scale;
      page.drawImage(style.logo, { x: x + PAD, y: headerTop - height, width, height });
      textX += width + 7;
    }
    const headerWidth = x + CARD_WIDTH - PAD - textX;
    let cursor = headerTop - 8;
    const nameLines = wrapText(fonts.bold, toWinAnsi(style.retreat.name), 8.5, headerWidth, 2);
    for (const line of nameLines) {
      page.drawText(line, { x: textX, y: cursor, size: 8.5, font: fonts.bold, color: accent });
      cursor -= 9.5;
    }
    // Organizer and dates: two lines, or one when the name already takes two (the header is short).
    const dates = formatDateRange(style.retreat.startDate, style.retreat.endDate);
    const details = [style.retreat.organizer, dates].filter(Boolean);
    let detailLines = details;
    if (nameLines.length > 1) {
      // One line only: organizer and dates if they fit, otherwise just the dates (never cut them).
      const joined = toWinAnsi(details.join('  ·  '));
      detailLines = dates && fonts.regular.widthOfTextAtSize(joined, 6.5) > headerWidth ? [dates] : [joined];
    }
    for (const detail of detailLines) {
      const [line] = wrapText(fonts.regular, toWinAnsi(detail ?? ''), 6.5, headerWidth, 1);
      if (!line) continue;
      page.drawText(line, { x: textX, y: cursor, size: 6.5, font: fonts.regular, color: muted });
      cursor -= 8;
    }

    // Bottom block: room and table, allergies, QR.
    const hasQr = Boolean(card.phone && (card.givenNames || card.surnames));
    const leftWidth = CARD_WIDTH - 2 * PAD - (hasQr ? QR_SIZE + 8 : 0);
    const allergies = (card.allergies ?? []).map(toWinAnsi).filter(Boolean);
    let allergyHeight = 0;
    if (allergies.length > 0) {
      const lines = wrapText(fonts.bold, allergies.join(', '), 8, leftWidth - 8, 2);
      allergyHeight = 6 + 8 + lines.length * 9.5;
      const boxY = y + PAD;
      page.drawRectangle({ x: x + PAD, y: boxY, width: leftWidth, height: allergyHeight, color: rgb(1, 0.95, 0.8), borderColor: rgb(0.85, 0.5, 0), borderWidth: 0.8 });
      page.drawText('ALERGIAS E INTOLERANCIAS', { x: x + PAD + 4, y: boxY + allergyHeight - 9, size: 6.5, font: fonts.bold, color: rgb(0.55, 0.3, 0) });
      lines.forEach((line, index) => page.drawText(line, { x: x + PAD + 4, y: boxY + allergyHeight - 9 - 10 - index * 9.5 + 1, size: 8, font: fonts.bold, color: dark }));
    }
    const place = [placeLabel(card.room, 'Habitación'), placeLabel(card.table, 'Mesa')].filter(Boolean).join('  ·  ');
    if (place) {
      const text = toWinAnsi(place);
      const size = fitSize(fonts.bold, text, leftWidth, 9, 6);
      const free = BOTTOM_HEIGHT - allergyHeight;
      const baseline = y + PAD + allergyHeight + Math.max(2, (free - size) / 2);
      const [line] = wrapText(fonts.bold, text, size, leftWidth, 1);
      page.drawText(line ?? '', { x: x + PAD, y: baseline, size, font: fonts.bold, color: dark });
    }
    if (hasQr) this.#drawQr(page, x + CARD_WIDTH - PAD - QR_SIZE, y + PAD, card);

    // Name: big, centred between the header and the bottom block.
    const areaTop = headerTop - HEADER_LOGO_HEIGHT - 4;
    const areaBottom = y + PAD + BOTTOM_HEIGHT + 6;
    const name = toWinAnsi(card.name) || '—';
    const maxWidth = CARD_WIDTH - 2 * PAD;
    const single = fitSize(fonts.bold, name, maxWidth, 22, 13);
    /** @type {{ lines: string[], size: number }} */
    let layout = { lines: [name], size: single };
    if (fonts.bold.widthOfTextAtSize(name, single) > maxWidth) {
      const size = [16, 14, 12].find((s) => !wrapText(fonts.bold, name, s, maxWidth, 2).at(-1)?.endsWith('…')) ?? 10;
      layout = { lines: wrapText(fonts.bold, name, size, maxWidth, 2), size };
    }
    const lineHeight = layout.size * 1.18;
    const blockHeight = layout.size + (layout.lines.length - 1) * lineHeight;
    let baseline = (areaTop + areaBottom) / 2 + blockHeight / 2 - layout.size * 0.78;
    for (const line of layout.lines) {
      const width = fonts.bold.widthOfTextAtSize(line, layout.size);
      page.drawText(line, { x: x + (CARD_WIDTH - width) / 2, y: baseline, size: layout.size, font: fonts.bold, color: dark });
      baseline -= lineHeight;
    }
  }

  /**
   * vCard QR (name and phone only), black modules on white, drawn as horizontal runs.
   * @param {import('pdf-lib').PDFPage} page
   * @param {number} x
   * @param {number} y
   * @param {CardData} card
   */
  #drawQr(page, x, y, card) {
    const code = qrcode(0, 'L');
    code.addData(buildVCard({ givenNames: card.givenNames ?? '', surnames: card.surnames ?? '', phone: card.phone ?? '' }), 'Byte');
    code.make();
    const count = code.getModuleCount();
    const module = QR_SIZE / count;
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (!code.isDark(row, col)) continue;
        let end = col;
        while (end + 1 < count && code.isDark(row, end + 1)) end += 1;
        page.drawRectangle({ x: x + col * module, y: y + QR_SIZE - (row + 1) * module, width: (end - col + 1) * module, height: module, color: pdfLib.rgb(0, 0, 0) });
        col = end;
      }
    }
  }

  /**
   * Thin ticks in the sheet margins at every cut line of the cards on this page.
   * @param {import('pdf-lib').PDFPage} page
   * @param {{ cols: number, rows: number, originX: number, originY: number }} grid
   * @param {{ row: number, col: number }[]} used
   */
  #drawCutMarks(page, grid, used) {
    const color = pdfLib.rgb(0.5, 0.5, 0.5);
    const left = grid.originX;
    const right = grid.originX + grid.cols * CARD_WIDTH;
    const bottom = grid.originY;
    const top = grid.originY + grid.rows * CARD_HEIGHT;
    const lineY = new Set();
    const lineX = new Set();
    for (const { row, col } of used) {
      lineY.add(top - row * CARD_HEIGHT).add(top - (row + 1) * CARD_HEIGHT);
      lineX.add(left + col * CARD_WIDTH).add(left + (col + 1) * CARD_WIDTH);
    }
    const tick = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) =>
      page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.3, color });
    for (const y of lineY) {
      tick(left - MARK_OFFSET - MARK_LENGTH, y, left - MARK_OFFSET, y);
      tick(right + MARK_OFFSET, y, right + MARK_OFFSET + MARK_LENGTH, y);
    }
    for (const x of lineX) {
      tick(x, bottom - MARK_OFFSET - MARK_LENGTH, x, bottom - MARK_OFFSET);
      tick(x, top + MARK_OFFSET, x, top + MARK_OFFSET + MARK_LENGTH);
    }
  }
}

/**
 * "Habitación 12" for a bare number, the name itself when it already says what it is.
 * @param {string | null | undefined} name
 * @param {string} label
 * @returns {string}
 */
function placeLabel(name, label) {
  const text = String(name ?? '').trim();
  if (!text) return '';
  return /^\d+\s?[A-Za-z]?$/.test(text) ? `${label} ${text}` : text;
}

/**
 * Largest font size (between `max` and `min`) at which the text fits the width.
 * @param {import('pdf-lib').PDFFont} font
 * @param {string} text
 * @param {number} width
 * @param {number} max
 * @param {number} min
 * @returns {number}
 */
function fitSize(font, text, width, max, min) {
  const natural = font.widthOfTextAtSize(text, max);
  return natural <= width ? max : Math.max(min, (max * width) / natural);
}

/**
 * Greedy word wrap into at most `maxLines` lines; the last line ends in "…" when text is cut.
 * Words longer than a line are broken.
 * @param {import('pdf-lib').PDFFont} font
 * @param {string} text
 * @param {number} size
 * @param {number} width
 * @param {number} maxLines
 * @returns {string[]}
 */
export function wrapText(font, text, size, width, maxLines) {
  const fits = (/** @type {string} */ value) => font.widthOfTextAtSize(value, size) <= width;
  /** @type {string[]} */
  const lines = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    while (!fits(current) && current.length > 1) {
      let cut = current.length - 1;
      while (cut > 1 && !fits(current.slice(0, cut))) cut -= 1;
      lines.push(current.slice(0, cut));
      current = current.slice(cut);
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}
