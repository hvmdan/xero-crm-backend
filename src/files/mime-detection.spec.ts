import { detectMimeType, extensionForMime } from './mime-detection';

describe('MIME signature verification', () => {
  it('detects a PDF by signature, not by the declared content type', () => {
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n');
    expect(detectMimeType(pdf, 'text/plain')).toBe('application/pdf');
    expect(extensionForMime('application/pdf')).toBe('.pdf');
  });

  it('detects PNG, JPEG and GIF signatures', () => {
    expect(detectMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBe('image/png');
    expect(detectMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg')).toBe('image/jpeg');
    expect(detectMimeType(Buffer.from('GIF89a....'), 'image/gif')).toBe('image/gif');
  });

  it('derives the MIME type from content even when the declared type differs', () => {
    const pdf = Buffer.from('%PDF-1.7\n');
    expect(detectMimeType(pdf, 'image/png')).toBe('application/pdf');
  });

  it('rejects HTML disguised as CSV/text', () => {
    expect(detectMimeType(Buffer.from('<html><script>alert(1)</script></html>'), 'text/csv')).toBeNull();
  });

  it('rejects binary content declared as plain text', () => {
    expect(detectMimeType(Buffer.from([0x00, 0x01, 0x02, 0x03]), 'text/plain')).toBeNull();
  });

  it('recognises a DOCX container', () => {
    const zip = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('word/document.xml'),
      Buffer.alloc(32),
    ]);
    expect(detectMimeType(zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
  });
});
