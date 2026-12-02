import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PDFDocument } from 'pdf-lib';

import { formatDateRange } from '../../src/infrastructure/rendering/format.js';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  MIN_MARGIN,
  PAGE_SIZES,
  ParticipantCardsPdfRenderer,
  buildVCard,
  computeGrid,
  slotPosition,
} from '../../src/infrastructure/rendering/ParticipantCardsPdfRenderer.js';

const MM = 72 / 25.4;
const makeCards = (count) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Participante ${i + 1}`, room: null, table: null, givenNames: 'Ana', surnames: 'López', phone: '600123123', allergies: ['Leche'],
  }));
const render = (count, options = {}) => new ParticipantCardsPdfRenderer().render({ retreat: { name: 'Retiro de prueba' }, cards: makeCards(count), options });

describe('CR80 card sheet layout', () => {
  it('uses the real CR80 size (85.60 × 53.98 mm)', () => {
    assert.ok(Math.abs(CARD_WIDTH / MM - 85.6) < 0.001);
    assert.ok(Math.abs(CARD_HEIGHT / MM - 53.98) < 0.001);
  });

  it('fits the most cards inside the printable margins: 2 × 5 on A4, 2 × 4 on Letter', () => {
    for (const [size, cols, rows] of [['A4', 2, 5], ['LETTER', 2, 4]]) {
      const [width, height] = PAGE_SIZES[size];
      const grid = computeGrid(PAGE_SIZES[size]);
      assert.deepEqual([grid.cols, grid.rows, grid.perPage], [cols, rows, cols * rows]);
      assert.ok(grid.originX >= MIN_MARGIN - 1e-6 && grid.originY >= MIN_MARGIN - 1e-6, `${size} margins`);
      assert.ok(Math.abs(width - 2 * grid.originX - cols * CARD_WIDTH) < 1e-6, `${size} centred horizontally`);
      assert.ok(Math.abs(height - 2 * grid.originY - rows * CARD_HEIGHT) < 1e-6, `${size} centred vertically`);
      // One more row or column would not fit.
      assert.ok(width - 2 * MIN_MARGIN < (cols + 1) * CARD_WIDTH && height - 2 * MIN_MARGIN < (rows + 1) * CARD_HEIGHT);
    }
  });

  it('mirrors the back so both faces line up (columns on long-edge flip, rows on short-edge flip)', () => {
    const grid = computeGrid(PAGE_SIZES.A4);
    for (let index = 0; index < grid.perPage; index += 1) {
      const front = slotPosition(grid, index, 'front', 'long');
      const back = slotPosition(grid, index, 'back', 'long');
      assert.equal(back.row, front.row);
      assert.equal(back.col, grid.cols - 1 - front.col);
      // Flipping about the vertical axis: x → pageWidth − x (card edge to card edge).
      assert.ok(Math.abs(front.x + CARD_WIDTH / 2 + (back.x + CARD_WIDTH / 2) - PAGE_SIZES.A4[0]) < 1e-6);
      assert.equal(back.y, front.y);
      const shortBack = slotPosition(grid, index, 'back', 'short');
      assert.equal(shortBack.col, front.col);
      assert.ok(Math.abs(front.y + CARD_HEIGHT / 2 + (shortBack.y + CARD_HEIGHT / 2) - PAGE_SIZES.A4[1]) < 1e-6);
    }
  });
});

describe('ParticipantCardsPdfRenderer', () => {
  it('paginates without empty pages: a front and a back page per sheet', async () => {
    for (const [count, pages] of [[1, 2], [10, 2], [11, 4], [20, 4], [21, 6]]) {
      const { buffer, pageCount } = await render(count);
      assert.equal(pageCount, pages, `${count} cards`);
      assert.equal((await PDFDocument.load(buffer)).getPageCount(), pages);
    }
  });

  it('produces A4 pages at true scale with duplex hints', async () => {
    const { buffer, cardsPerPage } = await render(3);
    assert.equal(cardsPerPage, 10);
    const doc = await PDFDocument.load(buffer);
    const { width, height } = doc.getPage(0).getSize();
    assert.ok(Math.abs(width - PAGE_SIZES.A4[0]) < 0.01 && Math.abs(height - PAGE_SIZES.A4[1]) < 0.01);
    const preferences = doc.catalog.getViewerPreferences();
    assert.equal(preferences?.getPrintScaling()?.toString(), 'None');
    assert.equal(preferences?.getDuplex()?.toString(), 'DuplexFlipLongEdge');
    const short = await PDFDocument.load((await render(3, { flip: 'short', pageSize: 'letter' })).buffer);
    assert.equal(short.catalog.getViewerPreferences()?.getDuplex()?.toString(), 'DuplexFlipShortEdge');
    assert.ok(Math.abs(short.getPage(0).getSize().width - PAGE_SIZES.LETTER[0]) < 0.01);
  });

  it('copes with very long names, missing data and non-Latin characters without failing', async () => {
    const cards = [
      { name: 'María de los Ángeles Fernández-Villaescusa de la Fuente y Ortega-Montoya', room: 'x'.repeat(80), table: null, givenNames: null, surnames: null, phone: null, allergies: Array(30).fill('Frutos de cáscara') },
      { name: '李小龍 😀', room: null, table: null, givenNames: '李', surnames: '小龍', phone: '+34600', allergies: [] },
      { name: 'Supercalifragilisticoespialidosoextraordinarioypersistente', room: null, table: null, givenNames: 'A', surnames: 'B', phone: '1', allergies: [] },
    ];
    const { pageCount } = await new ParticipantCardsPdfRenderer().render({ retreat: { name: 'R'.repeat(200), organizer: 'O'.repeat(200) }, cards });
    assert.equal(pageCount, 2);
  });

  it('rejects an empty selection and unknown options', async () => {
    await assert.rejects(render(0), { code: 'NO_CARDS_TO_PRINT' });
    await assert.rejects(render(1, { pageSize: 'A3' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(render(1, { flip: 'diagonal' }), { code: 'VALIDATION_ERROR' });
  });
});

describe('retreat dates on the card', () => {
  it('writes the range in Spanish as short as it can', () => {
    assert.equal(formatDateRange('2026-03-12', '2026-03-14'), '12 al 14 de marzo de 2026');
    assert.equal(formatDateRange('2026-02-28', '2026-03-02'), '28 de febrero al 2 de marzo de 2026');
    assert.equal(formatDateRange('2026-12-30', '2027-01-02'), '30 de diciembre de 2026 al 2 de enero de 2027');
    assert.equal(formatDateRange('2026-03-12', '2026-03-12'), '12 de marzo de 2026');
    assert.equal(formatDateRange('2026-03-12', null), '12 de marzo de 2026');
    assert.equal(formatDateRange(null, null), null);
  });

  it('renders with dates, without them, and with a long name that wraps', async () => {
    const dated = { name: 'Retiro de prueba', organizer: 'Parroquia de ejemplo', startDate: '2026-03-12', endDate: '2026-03-14' };
    for (const retreat of [dated, { name: 'Retiro de prueba' }, { ...dated, name: 'R'.repeat(120) }]) {
      const { pageCount } = await new ParticipantCardsPdfRenderer().render({ retreat, cards: makeCards(3) });
      assert.equal(pageCount, 2);
    }
  });
});

describe('vCard of the QR', () => {
  it('has only name and phone, escaped', () => {
    const vcard = buildVCard({ givenNames: 'José, Antonio', surnames: 'Núñez; Pérez', phone: '+34 600 11-22 (33)' });
    assert.equal(
      vcard,
      ['BEGIN:VCARD', 'VERSION:3.0', 'N:Núñez\\; Pérez;José\\, Antonio;;;', 'FN:José\\, Antonio Núñez\\; Pérez', 'TEL;TYPE=CELL:+34600112233', 'END:VCARD'].join('\r\n'),
    );
  });
});
