import { buildContentDisposition } from './content-disposition';

describe('buildContentDisposition', () => {
  it('never emits raw CR/LF or quotes from a client filename', () => {
    const header = buildContentDisposition('report\r\nX-Injected: yes".pdf');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).toContain('filename="report__X-Injected: yes_.pdf"');
    expect(header).toContain("filename*=UTF-8''report%0D%0AX-Injected%3A%20yes%22.pdf");
  });

  it('encodes non-ASCII filenames while keeping an ASCII fallback', () => {
    const header = buildContentDisposition('facture-électricité.pdf');
    expect(header).toContain('filename="facture-_lectricit_.pdf"');
    expect(header).toContain("filename*=UTF-8''facture-%C3%A9lectricit%C3%A9.pdf");
  });

  it('replaces path separators and falls back for empty names', () => {
    expect(buildContentDisposition('../../etc/passwd')).toContain(
      'filename=".._.._etc_passwd"',
    );
    expect(buildContentDisposition('')).toBe(
      'attachment; filename="download"; filename*=UTF-8\'\'download',
    );
  });
});
