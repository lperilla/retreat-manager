import { AppError } from '../../domain/errors.js';
import { ODT_MIME } from '../../domain/services/attachments.js';

/** Upper bound for the uncompressed `content.xml` (a zip can inflate far beyond its own size). */
const MAX_CONTENT_XML_BYTES = 20 * 1024 * 1024;
/** Longest run of spaces a single `<text:s text:c="…"/>` may expand to. */
const MAX_REPEATED_SPACES = 100;

const NAMED_ENTITIES = Object.freeze({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" });

/**
 * @param {string} reason
 */
function notProcessable(reason) {
  return new AppError('ATTACHMENT_NOT_PROCESSABLE', 422, undefined, { reason });
}

/**
 * Reads a zip entry, refusing to inflate more than `limit` bytes.
 * @param {import('jszip').JSZipObject} entry
 * @param {number} limit
 * @returns {Promise<string>}
 */
function readBounded(entry, limit) {
  return new Promise((resolve, reject) => {
    /** @type {Uint8Array[]} */
    const chunks = [];
    let size = 0;
    const stream = entry.internalStream('uint8array');
    stream.on('data', (/** @type {Uint8Array} */ chunk) => {
      size += chunk.length;
      if (size > limit) {
        stream.pause();
        reject(notProcessable('the document is too large once unpacked'));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.resume();
  });
}

/**
 * @param {string} text
 * @returns {string}
 */
function decodeXmlEntities(text) {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|amp|quot|apos));/gi, (_match, decimal, hex, name) => {
    if (name) return NAMED_ENTITIES[/** @type {keyof typeof NAMED_ENTITIES} */ (name.toLowerCase())];
    const codePoint = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';
  });
}

/**
 * Plain text of an OpenDocument `content.xml`: paragraphs and headings (also empty ones) become
 * lines, tabs, line breaks and repeated spaces are kept, every other tag is dropped. Never HTML.
 * @param {string} xml
 * @returns {string}
 */
export function odtXmlToText(xml) {
  const body = /<office:text\b[^>]*>([\s\S]*?)<\/office:text>/.exec(xml);
  if (!body) return '';
  return decodeXmlEntities(
    body[1]
      .replace(/<text:tab\s*\/>/g, '\t')
      .replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_match, count) => ' '.repeat(Math.min(Number(count ?? 1), MAX_REPEATED_SPACES)))
      .replace(/<text:(?:p|h)\b[^>]*\/>/g, '\n')
      .replace(/<\/text:(?:p|h)>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  );
}

/**
 * Text of an ODT document (OpenDocument text).
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
export async function extractOdtText(bytes) {
  // jszip is loaded on first use, not at startup.
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const mimetype = await zip.file('mimetype')?.async('string');
  if (mimetype?.trim() !== ODT_MIME) throw notProcessable('content is not an ODT document');
  const content = zip.file('content.xml');
  if (!content) throw notProcessable('the ODT document has no content');
  return odtXmlToText(await readBounded(content, MAX_CONTENT_XML_BYTES));
}
