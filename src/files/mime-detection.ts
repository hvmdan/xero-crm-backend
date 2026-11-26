/**
 * Content-based MIME verification. The multipart `mimetype` field is
 * caller-controlled, so it is only used to disambiguate formats that share a
 * container (ZIP/OLE2). The final MIME type is derived from file signatures.
 */

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
  'application/zip',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'text/csv': '.csv',
  'text/plain': '.txt',
  'application/zip': '.zip',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export function extensionForMime(mime: string): string {
  return EXTENSIONS[mime] ?? '.bin';
}

function startsWith(buffer: Buffer, bytes: number[]): boolean {
  return bytes.every((byte, index) => buffer[index] === byte);
}

function isZip(buffer: Buffer): boolean {
  return (
    startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWith(buffer, [0x50, 0x4b, 0x07, 0x08])
  );
}

function isPlainText(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  const text = buffer.toString('utf8');
  // Replacement characters indicate invalid UTF-8 (binary content).
  if (text.includes('\uFFFD')) return false;
  const head = text.trimStart().slice(0, 200).toLowerCase();
  return !head.startsWith('<!doctype html') && !head.startsWith('<html') && !head.startsWith('<script');
}

/** Returns the verified MIME type, or null when the content is unsupported/mismatched. */
export function detectMimeType(buffer: Buffer, declaredMime: string): string | null {
  if (!buffer || buffer.length < 4) return null;

  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x47, 0x49, 0x46, 0x38, 0x37]) || startsWith(buffer, [0x47, 0x49, 0x46, 0x38, 0x39])) {
    return 'image/gif';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  if (isZip(buffer)) {
    if (buffer.includes(Buffer.from('word/document.xml'))) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (buffer.includes(Buffer.from('xl/workbook.xml'))) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    return 'application/zip';
  }

  // Legacy Office (OLE2) containers cannot be distinguished by signature
  // alone; accept only when the declared type is the matching Office type.
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (declaredMime === 'application/msword') return 'application/msword';
    if (declaredMime === 'application/vnd.ms-excel') return 'application/vnd.ms-excel';
    return null;
  }

  if ((declaredMime === 'text/csv' || declaredMime === 'text/plain') && isPlainText(buffer)) {
    return declaredMime;
  }

  return null;
}
