import { sealWebhookSecret, openWebhookSecret } from './webhook-secret';

describe('webhook secret at rest', () => {
  const key = '0'.repeat(64);

  it('round-trips a sealed secret', () => {
    const stored = sealWebhookSecret('a-very-secret-signing-key', key);
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain('a-very-secret-signing-key');
    expect(openWebhookSecret(stored, key)).toBe('a-very-secret-signing-key');
  });

  it('still reads legacy plaintext secrets', () => {
    expect(openWebhookSecret('legacy-plaintext-secret', key)).toBe('legacy-plaintext-secret');
  });

  it('refuses to seal without an encryption key', () => {
    expect(() => sealWebhookSecret('secret', '')).toThrow(/Encryption key/);
  });
});
