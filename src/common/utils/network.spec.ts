import { assertPublicWebhookUrl, isPrivateIp } from './network';

describe('webhook SSRF protections', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '192.168.1.1',
    '172.16.0.1',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
  ])('rejects private address %s', (address) => {
    expect(isPrivateIp(address)).toBe(true);
    const url = address.includes(':') ? `http://[${address}]/hook` : `http://${address}/hook`;
    expect(() => assertPublicWebhookUrl(url)).toThrow(/private|disallowed/i);
  });

  it('accepts a public address', () => {
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(assertPublicWebhookUrl('https://8.8.8.8/hook').hostname).toBe('8.8.8.8');
  });

  it('rejects credentials and non-http schemes before any request', () => {
    expect(() => assertPublicWebhookUrl('http://user:pass@8.8.8.8/hook')).toThrow(/credentials/);
    expect(() => assertPublicWebhookUrl('file:///etc/passwd')).toThrow(/http\(s\)/);
  });

  it('honours the explicit local-development override', () => {
    expect(assertPublicWebhookUrl('http://127.0.0.1:9876/hook', true).port).toBe('9876');
  });
});
