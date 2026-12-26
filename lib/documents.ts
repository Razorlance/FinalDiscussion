import { extname } from 'node:path';
import { crc32 } from 'node:zlib';
import { SaxesParser } from 'saxes';
import { fromBuffer, type Entry } from 'yauzl';

type Fragment = { label: string; text: string };
type Extraction = { text: string; fragments: Fragment[]; truncated: boolean };

const MAX_FILE = 10 * 1024 * 1024;
const MAX_ZIP_BYTES = 64 * 1024 * 1024;
const MAX_XML_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2048;
const MAX_PDF_PAGES = 200;
const MAX_TEXT = 60_000;
const FRAGMENT_SIZE = 4_000;

function fragmentsFor(section: string, budget: number, label: (index: number) => string) {
  const text = section.trim();
  const fragments: Fragment[] = [];
  let position = 0;
  while (position < text.length && budget > 0) {
    let end = Math.min(text.length, position + Math.min(budget, FRAGMENT_SIZE));
    if (end < text.length) {
      const paragraph = text.lastIndexOf('\n', end - 1);
      const space = text.lastIndexOf(' ', end - 1);
      const split = paragraph > position + FRAGMENT_SIZE / 2 ? paragraph : space;
      if (split > position + FRAGMENT_SIZE / 2) end = split;
      if (/[\uDC00-\uDFFF]/.test(text[end])) end--;
    }
    if (end <= position) break;
    const fragment = text.slice(position, end).trim();
    if (fragment) {
      fragments.push({ label: label(fragments.length + 1), text: fragment });
      budget -= fragment.length + 2;
    }
    position = end;
  }
  return { fragments, truncated: position < text.length };
}

function readText(bytes: Buffer) {
  let encoding = 'utf-8';
  const first = bytes.length >= 2 ? bytes.readUInt16BE(0) : 0;
  if (first === 0xfffe) encoding = 'utf-16le';
  else if (first === 0xfeff) encoding = 'utf-16be';
  return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

const CONTENT_TYPES = '[Content_Types].xml';
const MAIN_DOCUMENT = 'word/document.xml';
const WORD_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);

function unzipDocx(bytes: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error || !zip) return reject(new Error('The DOCX ZIP archive is corrupt or invalid.'));
      const parts = new Map<string, Buffer>();
      const entries = new Set<string>();
      let totalBytes = 0;
      let failed = false;
      const fail = (message: string) => {
        if (failed) return;
        failed = true;
        reject(new Error(message));
        zip.close();
      };
      zip.on('error', () => fail('The DOCX ZIP archive is corrupt or invalid.'));
      zip.on('end', () => {
        if (!failed) {
          zip.close();
          resolve(parts);
        }
      });
      if (zip.entryCount > MAX_ZIP_ENTRIES) return fail('The DOCX archive has too many entries.');
      zip.on('entry', (entry: Entry) => {
        if (failed) return;
        if (entry.generalPurposeBitFlag & 0x41) return fail('Encrypted DOCX files are not supported.');
        if (entries.has(entry.fileName)) return fail('The DOCX archive has duplicate entries.');
        entries.add(entry.fileName);
        totalBytes += entry.uncompressedSize;
        if (totalBytes > MAX_ZIP_BYTES) return fail('The expanded DOCX exceeds its size limit.');
        if (entry.fileName !== CONTENT_TYPES && entry.fileName !== MAIN_DOCUMENT) return zip.readEntry();
        if (entry.uncompressedSize > MAX_XML_BYTES) return fail('The DOCX XML exceeds its size limit.');
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return fail('The DOCX XML entry could not be opened.');
          const chunks: Buffer[] = [];
          let size = 0;
          stream.on('error', () => fail('The DOCX XML entry is corrupt.'));
          stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_XML_BYTES) {
              stream.destroy();
              fail('The DOCX XML exceeds its size limit.');
            } else if (!failed) {
              chunks.push(chunk);
            }
          });
          stream.on('end', () => {
            if (failed) return;
            const part = Buffer.concat(chunks, size);
            if (crc32(part) !== entry.crc32) return fail('The DOCX XML entry has an invalid checksum.');
            parts.set(entry.fileName, part);
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

async function docxText(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) {
    throw new Error('Encrypted DOCX and legacy Office files are not supported.');
  }
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) throw new Error('This file is not a DOCX archive.');
  const parts = await unzipDocx(bytes);
  const manifest = parts.get(CONTENT_TYPES);
  const document = parts.get(MAIN_DOCUMENT);
  if (!manifest || !document) throw new Error('The archive is missing its Word document or content type manifest.');

  const parser = () => {
    const xml = new SaxesParser({ xmlns: true });
    xml.on('doctype', () => { throw new Error('DTD forbidden'); });
    return xml;
  };
  let validManifest = false;
  try {
    const xml = parser();
    const contentNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types';
    let depth = 0;
    xml.on('opentag', tag => {
      depth++;
      if (depth === 1 && (tag.uri !== contentNamespace || tag.local !== 'Types')) throw new Error('Invalid root');
      if (depth === 2 && tag.uri === contentNamespace && tag.local === 'Override' &&
          tag.attributes.PartName?.value === `/${MAIN_DOCUMENT}` &&
          tag.attributes.ContentType?.value === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml') validManifest = true;
    });
    xml.on('closetag', () => { depth--; });
    xml.write(readText(manifest)).close();
  } catch {
    throw new Error('The DOCX content type manifest is invalid.');
  }
  if (!validManifest) throw new Error('Only standard Word DOCX documents are supported.');

  let text = '';
  let truncated = false;
  let foundBody = false;
  const append = (value: string) => {
    const remaining = MAX_TEXT + 1 - text.length;
    if (value.length > remaining) truncated = true;
    if (remaining > 0) text += value.slice(0, remaining);
  };
  try {
    const xml = parser();
    const tags: string[] = [];
    xml.on('opentag', tag => {
      const part = WORD_NAMESPACES.has(tag.uri) ? tag.local : '';
      tags.push(part);
      if (tags.length === 1 && part !== 'document') throw new Error('Invalid root');
      if (tags.length === 2 && part === 'body') foundBody = true;
      if (tags[1] !== 'body') return;
      if (part === 'tab') append('\t');
      if (part === 'br' || part === 'cr') append('\n');
    });
    const extractText = (value: string) => {
      if (tags[1] === 'body' && tags[tags.length - 1] === 't') append(value);
    };
    xml.on('text', extractText);
    xml.on('cdata', extractText);
    xml.on('closetag', () => {
      if (tags[1] === 'body' && tags[tags.length - 1] === 'p') append('\n');
      tags.pop();
    });
    xml.write(readText(document)).close();
  } catch {
    throw new Error('The DOCX document XML is invalid.');
  }
  if (!foundBody) throw new Error('The DOCX is missing its document body.');
  return { text, truncated };
}

async function pdfFragments(bytes: Buffer, name: string): Promise<Omit<Extraction, 'text'>> {
  if (!/^%PDF-\d\.\d\b/.test(bytes.subarray(0, 16).toString('ascii'))) throw new Error('This file is not a PDF.');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), stopAtErrors: true, enableXfa: false, useSystemFonts: false });
  const fragments: Fragment[] = [];
  let truncated = false;
  let budget = MAX_TEXT;
  try {
    const pdf = await task.promise;
    if (await pdf.getPermissions() !== null) throw new Error('Encrypted PDF');
    const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
    truncated = pages < pdf.numPages;
    for (let number = 1; number <= pages; number++) {
      const page = await pdf.getPage(number);
      const reader = page.streamTextContent().getReader();
      let text = '';
      try {
        outer: for (;;) {
          const next = await reader.read();
          if (next.done) break;
          for (const item of next.value.items) {
            if (!('str' in item)) continue;
            const available = budget + 1 - text.length;
            text += item.str.slice(0, available);
            if (item.str.length >= available) {
              truncated = true;
              await reader.cancel();
              break outer;
            }
            text += item.hasEOL ? '\n' : ' ';
            if (text.length > budget) {
              truncated = true;
              await reader.cancel();
              break outer;
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      const pageResult = fragmentsFor(text, budget, i => `${name}, page ${number}${i > 1 ? `, part ${i}` : ''}`);
      for (const fragment of pageResult.fragments) budget -= fragment.text.length + 2;
      fragments.push(...pageResult.fragments);
      page.cleanup();
      truncated ||= pageResult.truncated;
      if (budget <= 0 || pageResult.truncated) {
        truncated ||= number < pdf.numPages;
        break;
      }
    }
    return { fragments, truncated };
  } catch (error) {
    if (error instanceof Error && (error.name === 'PasswordException' || error.message === 'Encrypted PDF')) {
      throw new Error('Encrypted PDF files are not supported.');
    }
    throw new Error('The PDF is corrupt or its text could not be extracted.');
  } finally {
    await task.destroy().catch(() => {});
  }
}

export async function extractDocument(name: string, bytes: Buffer): Promise<Extraction> {
  if (!bytes.length) throw new Error('The attachment is empty.');
  if (bytes.length > MAX_FILE) throw new Error('The attachment exceeds the 10 MB file limit.');
  const ext = extname(name).toLowerCase();
  let result: Omit<Extraction, 'text'>;
  if (ext === '.pdf') {
    result = await pdfFragments(bytes, name);
  } else {
    let text: string;
    let sourceTruncated = false;
    if (ext === '.docx') {
      ({ text, truncated: sourceTruncated } = await docxText(bytes));
    } else if (ext === '.txt' || ext === '.md') {
      try {
        text = readText(bytes);
      } catch {
        throw new Error('Text attachments must be valid UTF-8 or BOM-marked UTF-16.');
      }
      if (/[\x00-\x08\x0B\x0E-\x1F\x7F-\x9F]/.test(text) || /^\s*%PDF-\d\.\d\b/.test(text)) {
        throw new Error('The attachment does not contain plain text in the declared format.');
      }
    } else {
      throw new Error('Only PDF, DOCX, TXT, and MD attachments are supported.');
    }
    result = fragmentsFor(text.replace(/\r\n?/g, '\n'), MAX_TEXT, i => `${name}, fragment ${i}`);
    result.truncated ||= sourceTruncated;
  }
  if (!result.fragments.length) throw new Error(ext === '.pdf'
    ? `No extractable PDF text was found${result.truncated ? ' within the scanned pages' : ''}; OCR is not supported.`
    : 'No extractable text was found in the attachment.');
  return { ...result, text: result.fragments.map(fragment => fragment.text).join('\n\n') };
}
