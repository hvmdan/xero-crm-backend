/**
 * Builds a safe Content-Disposition header. The ASCII fallback drops control
 * characters (including CR/LF) and quotes, while the RFC 5987 filename* value
 * preserves non-ASCII names. Callers should never put a raw client filename in
 * a response header.
 */
export function buildContentDisposition(filename: string): string {
  const trimmed = (filename ?? '').trim();
  const asciiFallback = (trimmed || 'download')
    .slice(0, 200)
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\/\r\n\t]/g, '_');

  const encoded = encodeURIComponent(trimmed || 'download')
    .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    .slice(0, 600);

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
