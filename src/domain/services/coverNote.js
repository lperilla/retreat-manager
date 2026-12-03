/**
 * Cover notes: e-mails whose text only accompanies an attachment ("Adjunto la carta de Ana",
 * "Carta Juan Pérez", "Por si acaso no la habéis recibido, os la paso en Word") and says
 * nothing of its own to the participant. The letter is the attached document, so printing
 * the e-mail sheet wastes paper.
 *
 * The decision is not "the text is short": it is "once greetings, delivery words, file words,
 * the participant's name and the sender's name are removed, (almost) nothing is left".
 * A short real message ("Te queremos mucho, ¡ánimo!") keeps its own words and stays a letter.
 */
import { DEFAULTS } from '../constants.js';
import { AttachmentKind, classifyAttachment } from './attachments.js';
import { cleanForAnalysis, meaningfulLength, normalizeText, parseSenderName } from './text.js';

/** Words that show the text is about delivering or naming the attachment (folded: no accents, lower case). */
const DELIVERY_AND_FILE_WORDS = new Set([
  'adjunto', 'adjunta', 'adjuntos', 'adjuntas', 'adjuntar', 'adjunte', 'adjuntamos',
  'envio', 'envia', 'enviamos', 'enviar', 'enviado', 'enviada', 'envie', 'reenvio', 'reenvia', 'reenviamos',
  'mando', 'manda', 'mandamos', 'mandar', 'mandado', 'mandada',
  'paso', 'pasamos', 'pasar', 'remito', 'remitimos',
  'recibido', 'recibida', 'recibir', 'recibis', 'recibisteis', 'llegado', 'llegada',
  'carta', 'cartas', 'archivo', 'archivos', 'fichero', 'documento', 'documentos',
  'pdf', 'word', 'docx', 'odt', 'escaneada', 'escaneado', 'escaner', 'copia', 'version',
]);

/** Greetings, courtesy and filler that carry no message for the participant. */
const COURTESY_AND_FILLER_WORDS = new Set([
  'hola', 'buenas', 'buenos', 'buen', 'buena', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches',
  'saludo', 'saludos', 'gracias', 'muchas', 'muchisimas', 'favor', 'cordial', 'cordialmente', 'atentamente', 'atte',
  'abrazo', 'abrazos', 'beso', 'besos', 'estimado', 'estimados', 'estimada', 'querido', 'queridos', 'querida',
  'acaso', 'bien', 'caso', 'vez', 'aqui', 'adios', 'luego', 'retiro', 'participante', 'integrante',
]);

/** Spanish function words (articles, prepositions, pronouns, common verbs). */
const FUNCTION_WORDS = new Set([
  'a', 'al', 'algo', 'ante', 'con', 'como', 'contra', 'cual', 'cuando', 'de', 'del', 'desde', 'donde', 'e', 'el', 'ella',
  'ellos', 'en', 'entre', 'era', 'eres', 'es', 'esa', 'ese', 'eso', 'esta', 'estan', 'estar', 'estas', 'este', 'esto',
  'estos', 'estoy', 'fue', 'ha', 'habeis', 'haber', 'han', 'hasta', 'hay', 'he', 'hemos', 'la', 'las', 'le', 'les', 'lo',
  'los', 'mas', 'me', 'mi', 'mis', 'muy', 'ni', 'no', 'nos', 'nuestra', 'nuestro', 'o', 'os', 'para', 'pero', 'por', 'que',
  'quien', 'se', 'sea', 'ser', 'si', 'sin', 'sobre', 'son', 'soy', 'su', 'sus', 'tambien', 'tb', 'te', 'tras', 'tu', 'tus',
  'u', 'un', 'una', 'unas', 'uno', 'unos', 'va', 'van', 'y', 'ya',
]);

const WORD = /[\p{L}\p{N}]+/gu;
/** Words shorter than this carry no message ("ok", "a"); pure numbers neither. */
const MIN_CONTENT_WORD_LENGTH = 3;

/**
 * @param {string} text
 * @returns {string[]}
 */
function wordsOf(text) {
  return normalizeText(text).match(WORD) ?? [];
}

/**
 * @param {...string} names
 * @returns {Set<string>}
 */
function nameWords(...names) {
  return new Set(names.flatMap(wordsOf));
}

/**
 * True when the e-mail text says nothing of its own and only accompanies an attachment.
 * An empty text (or only a signature or quoted text) counts as a cover note.
 * @param {{ body?: string, from?: string, participantName?: string }} input
 * @returns {boolean}
 */
export function isEnvelopeText({ body = '', from = '', participantName = '' }) {
  const text = cleanForAnalysis({ body, from });
  const words = wordsOf(text);
  if (words.length === 0) return true;
  if (meaningfulLength(text) > DEFAULTS.COVER_NOTE_MAX_CHARS) return false;

  const names = nameWords(participantName, parseSenderName(from));
  let mentionsDelivery = false;
  let contentWords = 0;
  for (const word of words) {
    if (DELIVERY_AND_FILE_WORDS.has(word)) {
      mentionsDelivery = true;
    } else if (
      !COURTESY_AND_FILLER_WORDS.has(word) &&
      !FUNCTION_WORDS.has(word) &&
      !names.has(word) &&
      word.length >= MIN_CONTENT_WORD_LENGTH &&
      !/^\p{N}+$/u.test(word)
    ) {
      contentWords += 1;
    }
  }
  return mentionsDelivery && contentWords <= DEFAULTS.COVER_NOTE_MAX_CONTENT_WORDS;
}

const PRINTABLE_KINDS = new Set([AttachmentKind.IMAGE, AttachmentKind.PDF, AttachmentKind.DOCX, AttachmentKind.ODT]);
const DOCUMENT_KINDS = new Set([AttachmentKind.PDF, AttachmentKind.DOCX, AttachmentKind.ODT]);

/**
 * A letter whose e-mail sheet need not be printed: its text is a cover note and its
 * attachments are printable, at least one of them a document (PDF, Word or ODT). A lone
 * image does not qualify (a short message with a family photo is usually the letter), and
 * an attachment that cannot be printed keeps the sheet so its warning is not lost.
 * @param {Pick<import('../entities/Letter.js').Letter, 'cleanBody' | 'from' | 'attachments'>} letter
 * @param {string} participantName
 * @returns {boolean}
 */
export function isCoverNoteLetter(letter, participantName) {
  const kinds = letter.attachments.map(classifyAttachment);
  if (!kinds.some((kind) => DOCUMENT_KINDS.has(kind))) return false;
  if (!kinds.every((kind) => PRINTABLE_KINDS.has(kind))) return false;
  return isEnvelopeText({ body: letter.cleanBody, from: letter.from, participantName });
}
