import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isCoverNoteLetter, isEnvelopeText } from '../../src/domain/services/coverNote.js';
import { makeLetter } from '../helpers/domainFixtures.js';

const PDF = { filename: 'carta.pdf', mimeType: 'application/pdf', size: 13_500 };
const DOCX = { filename: 'Carta.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 20_000 };
const ODT = { filename: 'Carta.odt', mimeType: 'application/vnd.oasis.opendocument.text', size: 20_000 };
const JPEG = { filename: 'foto.jpg', mimeType: 'image/jpeg', size: 90_000 };
const MOV = { filename: 'video.mov', mimeType: 'video/quicktime', size: 90_000 };
const EXE = { filename: 'setup.exe', mimeType: 'application/x-msdownload', size: 1000 };

const FROM = 'Familia Ejemplo <familia@example.com>';
const envelope = (body, participantName = 'Marta Ejemplo Prueba') => isEnvelopeText({ body, from: FROM, participantName });

describe('isEnvelopeText: the e-mail text only accompanies an attachment', () => {
  it('a title with the participant name', () => {
    assert.equal(envelope('Carta Marta Ejemplo'), true);
  });

  it('a note saying whom the letter is for', () => {
    assert.equal(envelope('Hola buenas tardes, esta carta es para Marta Ejemplo.\n\nMuchas gracias, saludos.'), true);
  });

  it('a note saying the letter is attached, with a signature after the closing', () => {
    assert.equal(envelope('Buenos días,\n\nAdjunto carta para Marta Ejemplo.\n\nUn saludo,\n\nPedro y Tere'), true);
  });

  it('a note offering the letter again in another format', () => {
    assert.equal(envelope('Por si acaso no la habéis recibido bien, os la paso también en Word.'), true);
  });

  it('accents and capitals do not matter, also in the participant name', () => {
    assert.equal(envelope('CARTA PARA MARTA EJEMPLO', 'Márta Ejémplo Prueba'), true);
  });

  it('an empty text, a mobile footer or only a quote count as nothing to print', () => {
    assert.equal(envelope(''), true);
    assert.equal(envelope('Enviado desde mi iPhone'), true);
  });

  it('a short real message keeps its own words and is a letter', () => {
    assert.equal(envelope('Te mando un abrazo enorme y mucho ánimo'), false);
    assert.equal(envelope('Ánimo, estamos contigo, hijo mío'), false);
  });

  it('a short message that does not mention the attachment is a letter, even with few words', () => {
    assert.equal(envelope('Te queremos mucho'), false);
  });

  it('a long text is never a cover note, whatever words it contains', () => {
    const long = `Adjunto carta para Marta Ejemplo. ${'Hemos pensado mucho en ti durante estos días y queremos que sepas lo orgullosos que estamos. '.repeat(4)}`;
    assert.equal(envelope(long), false);
  });
});

describe('isCoverNoteLetter: the e-mail sheet need not be printed', () => {
  const letter = (cleanBody, attachments) => makeLetter({ cleanBody, from: FROM, attachments });
  const check = (cleanBody, attachments) => isCoverNoteLetter(letter(cleanBody, attachments), 'Marta Ejemplo Prueba');

  it('cover note with a PDF, Word or ODT', () => {
    assert.equal(check('Carta Marta Ejemplo', [PDF]), true);
    assert.equal(check('Adjunto carta para Marta Ejemplo. Un saludo', [DOCX]), true);
    assert.equal(check('Carta de Marta Ejemplo', [ODT]), true);
  });

  it('a real message with a PDF keeps its sheet', () => {
    assert.equal(check('Te mando un abrazo enorme y mucho ánimo', [PDF]), false);
  });

  it('no attachments: nothing to print instead', () => {
    assert.equal(check('Carta Marta Ejemplo', []), false);
  });

  it('a lone image does not qualify, but an image next to a document does', () => {
    assert.equal(check('Carta Marta Ejemplo', [JPEG]), false);
    assert.equal(check('Carta Marta Ejemplo', [PDF, JPEG]), true);
  });

  it('an attachment that cannot be printed keeps the sheet so its warning is not lost', () => {
    assert.equal(check('Carta Marta Ejemplo', [PDF, MOV]), false);
    assert.equal(check('Carta Marta Ejemplo', [PDF, EXE]), false);
  });
});
