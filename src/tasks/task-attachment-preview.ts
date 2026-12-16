import { extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';

export interface TaskAttachmentTextPreview {
  kind: 'text' | 'csv';
  text: string;
  truncated: boolean;
}

const MAX_PREVIEW_CHARS = 2400;
const MAX_PREVIEW_LINES = 45;
const MAX_XML_UNCOMPRESSED_BYTES = 512 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

/**
 * Extrai a prévia textual da primeira página de documentos suportados
 * (`.txt`, `.csv`, `.docx` e `.odt`) diretamente em memória, sem dependências
 * externas. Retorna `null` para formatos binários/imagens ou arquivos inválidos.
 */
export function extractDocumentPreviewText(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): TaskAttachmentTextPreview | null {
  const ext = extname(fileName).toLowerCase();
  const mime = mimeType.split(';')[0].trim().toLowerCase();

  if (ext === '.csv' || mime === 'text/csv') {
    return clipPreviewText(decodePlainText(buffer), 'csv');
  }

  if (ext === '.txt' || mime === 'text/plain') {
    return clipPreviewText(decodePlainText(buffer), 'text');
  }

  if (
    ext === '.docx' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const xml = readZipEntryText(buffer, 'word/document.xml');
    if (!xml) return null;
    return clipPreviewText(xmlToPlainText(xml), 'text');
  }

  if (ext === '.odt' || mime === 'application/vnd.oasis.opendocument.text') {
    const xml = readZipEntryText(buffer, 'content.xml');
    if (!xml) return null;
    return clipPreviewText(xmlToPlainText(xml), 'text');
  }

  return null;
}

function decodePlainText(buffer: Buffer): string {
  return buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
}

function clipPreviewText(
  raw: string,
  kind: 'text' | 'csv',
): TaskAttachmentTextPreview {
  const normalized = raw.trim();
  if (!normalized) {
    return { kind, text: '', truncated: false };
  }

  const lines = normalized.split('\n');
  let truncated = false;
  let sliced = lines;

  if (lines.length > MAX_PREVIEW_LINES) {
    sliced = lines.slice(0, MAX_PREVIEW_LINES);
    truncated = true;
  }

  let text = sliced.join('\n');
  if (text.length > MAX_PREVIEW_CHARS) {
    text = text.slice(0, MAX_PREVIEW_CHARS).trimEnd();
    truncated = true;
  }

  return { kind, text, truncated };
}

function readZipEntryText(buffer: Buffer, entryName: string): string | null {
  if (buffer.length < 22) return null;

  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;

  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset < 0) return null;

  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const centralDirEnd = centralDirOffset + centralDirSize;

  if (centralDirOffset > buffer.length || centralDirEnd > buffer.length) {
    return null;
  }

  let cursor = centralDirOffset;
  while (cursor + 46 <= centralDirEnd) {
    if (buffer.readUInt32LE(cursor) !== CENTRAL_DIR_SIGNATURE) {
      return null;
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLength;
    if (nameEnd > centralDirEnd) return null;

    const currentName = buffer.subarray(nameStart, nameEnd).toString('utf8');
    cursor = nameEnd + extraLength + commentLength;

    if (currentName !== entryName) continue;

    if (
      uncompressedSize > MAX_XML_UNCOMPRESSED_BYTES ||
      localHeaderOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_SIGNATURE
    ) {
      return null;
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataStart > buffer.length || dataEnd > buffer.length) {
      return null;
    }

    const compressed = buffer.subarray(dataStart, dataEnd);

    try {
      if (compressionMethod === 0) {
        return compressed
          .subarray(0, MAX_XML_UNCOMPRESSED_BYTES)
          .toString('utf8');
      }

      if (compressionMethod === 8) {
        const inflated = inflateRawSync(compressed, {
          maxOutputLength: MAX_XML_UNCOMPRESSED_BYTES,
        });
        return inflated.toString('utf8');
      }
    } catch {
      return null;
    }

    return null;
  }

  return null;
}

function xmlToPlainText(xml: string): string {
  const withBreaks = xml
    .replace(/<\/w:p>|<\/text:p>|<\/text:h>/gi, '\n')
    .replace(
      /<w:br[^>]*\/>|<w:cr[^>]*\/>|<text:line-break[^>]*\/>/gi,
      '\n',
    )
    .replace(/<w:tab[^>]*\/>|<text:tab[^>]*\/>/gi, '\t')
    .replace(/<[^>]+>/g, '');

  return decodeXmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,
    (full, entity: string) => {
      if (entity === 'amp') return '&';
      if (entity === 'lt') return '<';
      if (entity === 'gt') return '>';
      if (entity === 'quot') return '"';
      if (entity === 'apos') return "'";

      if (entity.startsWith('#x')) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isNaN(code) ? full : String.fromCodePoint(code);
      }

      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isNaN(code) ? full : String.fromCodePoint(code);
      }

      return full;
    },
  );
}
