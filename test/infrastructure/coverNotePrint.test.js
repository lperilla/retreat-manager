import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createBatchExportPayload } from '../../src/domain/entities/BatchExportPayload.js';
import { HtmlPacketRenderer } from '../../src/infrastructure/rendering/HtmlPacketRenderer.js';
import { PACKET_CSS } from '../../src/infrastructure/rendering/packetStyles.js';
import { makeLetter } from '../helpers/domainFixtures.js';

const PDF = { filename: 'carta.pdf', mimeType: 'application/pdf', size: 13_500 };
const DOCX = { filename: 'Carta.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 20_000 };
const ODT = { filename: 'Carta.odt', mimeType: 'application/vnd.oasis.opendocument.text', size: 20_000 };
const MOV = { filename: 'video.mov', mimeType: 'video/quicktime', size: 90_000 };

/** Attachment processor double: documents have a fixed text; nothing is downloaded. */
const attachments = {
  async extractText() {
    return 'Querido Marta: esta es la carta real escrita en el documento.';
  },
  async getContent() {
    throw new Error('not used');
  },
};

const letter = (subject, cleanBody, files) => makeLetter({ subject, cleanBody, from: 'Familia Ejemplo <familia@example.com>', attachments: files });
const payloadFor = (...letters) =>
  createBatchExportPayload({
    generatedAt: new Date('2026-11-21T10:00:00Z'),
    timeZone: 'Europe/Madrid',
    sections: [{ participant: { id: 'marta', displayName: 'Marta Ejemplo Prueba' }, letters, letterCount: letters.length }],
  });
const render = (payload, options) => new HtmlPacketRenderer({ attachments }).render(payload, { toolbar: true, ...options });

describe('print view without the sheet of cover notes', () => {
  const pdfNote = letter('Carta Marta', 'Carta Marta Ejemplo', [PDF]);
  const wordNote = letter('Carta de la familia', 'Adjunto carta para Marta Ejemplo. Un saludo', [DOCX]);
  const odtNote = letter('Otra carta', 'Carta de Marta Ejemplo', [ODT]);
  const realWithPdf = letter('Para ti', 'Te mando un abrazo enorme y mucho ánimo', [PDF]);

  it('leaves out the whole sheet of a cover note whose only content is a PDF, and says so in the toolbar', async () => {
    const html = await render(payloadFor(pdfNote, realWithPdf), { omitCoverNotes: true });
    assert.equal(html.includes('Carta Marta</h2>'), false);
    assert.match(html, /Para ti<\/h2>/);
    assert.match(html, /1 hoja omitida: solo avisaban de un PDF adjunto/);
  });

  it('prints a Word or ODT cover note like any letter (recipient, sender, date, subject, document) but without the note', async () => {
    const html = await render(payloadFor(wordNote, odtNote), { omitCoverNotes: true });
    assert.equal((html.match(/esta es la carta real escrita en el documento/g) ?? []).length, 2);
    for (const shown of ['Para: Marta Ejemplo Prueba', 'De: Familia Ejemplo', 'Carta de la familia</h2>', 'Otra carta</h2>', 'Documento adjunto: Carta.docx', 'Documento adjunto: Carta.odt']) {
      assert.ok(html.includes(shown), shown);
    }
    assert.equal(html.includes('Adjunto carta para'), false);
    assert.equal(html.includes('hoja omitida'), false);
    assert.equal(html.includes('hojas omitidas'), false);
  });

  it('prints the same sheet for a cover note whether printed with the others or on its own', async () => {
    const together = await render(payloadFor(wordNote), { omitCoverNotes: true });
    const alone = await render(payloadFor(wordNote));
    const sheet = (html) => /<article class="letter">[^]*?<\/article>/.exec(html)?.[0].replace(/<div class="letter-body">Adjunto carta para Marta Ejemplo\. Un saludo<\/div>/, '').replace(/\s+/g, ' ');
    assert.equal(sheet(together), sheet(alone));
  });

  it('does not print the signature logo of a cover note', async () => {
    const logo = { filename: 'logo.png', mimeType: 'image/png', size: 5000, contentId: 'logo@x' };
    const html = await render(payloadFor(letter('Con logo', 'Adjunto carta para Marta Ejemplo [cid:logo@x]', [DOCX, logo])), { omitCoverNotes: true });
    assert.equal(html.includes('<img'), false);
    assert.match(html, /Documento adjunto: Carta\.docx/);
  });

  it('does not print an empty section when every letter was a PDF cover note', async () => {
    const html = await render(payloadFor(pdfNote), { omitCoverNotes: true });
    assert.equal(html.includes('<section class="participant">'), false);
    assert.match(html, /1 hoja omitida/);
  });

  it('keeps every sheet unless omission is requested (single letters, exports)', async () => {
    const html = await render(payloadFor(pdfNote, wordNote));
    assert.match(html, /Carta Marta<\/h2>/);
    assert.match(html, /Documento adjunto: Carta\.docx/);
    assert.equal(html.includes('hoja omitida'), false);
    assert.equal(html.includes('hojas omitidas'), false);
  });

  it('keeps every sheet when attachments are not included: there is nothing to print instead', async () => {
    const html = await render(payloadFor(pdfNote), { omitCoverNotes: true, includeAttachments: false });
    assert.match(html, /Carta Marta<\/h2>/);
    assert.equal(html.includes('hoja omitida'), false);
  });

  it('keeps the sheet when another attachment cannot be printed, so its warning is not lost', async () => {
    const html = await render(payloadFor(letter('Con vídeo', 'Carta Marta Ejemplo', [PDF, MOV])), { omitCoverNotes: true });
    assert.match(html, /Con vídeo<\/h2>/);
    assert.match(html, /Adjunto no imprimible: video\.mov/);
  });

  it('prints documents without the side line of the old frame', () => {
    const rule = /\.letter-document \{[^}]*\}/.exec(PACKET_CSS)?.[0] ?? '';
    assert.ok(rule);
    assert.equal(/border-left|background/.test(rule), false);
  });

  it('puts every attached document on its own sheet, in order, without a break right after the header', async () => {
    const html = await render(payloadFor(letter('Dos documentos', 'Texto de la carta', [DOCX, ODT])));
    const sections = html.match(/<section class="letter-document">/g) ?? [];
    assert.equal(sections.length, 2);
    assert.ok(html.indexOf('Documento adjunto: Carta.docx') < html.indexOf('Documento adjunto: Carta.odt'));
    assert.match(PACKET_CSS, /\.letter-document, \.letter-image \{ break-before: page; page-break-before: always; \}/);
    assert.match(PACKET_CSS, /\.letter-header \+ \.letter-document, \.letter-header \+ \.letter-image \{ break-before: auto;/);
    assert.ok(PACKET_CSS.indexOf('.letter-document, .letter-image {') > PACKET_CSS.indexOf('@media print'));
  });
});
