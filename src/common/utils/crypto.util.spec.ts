import { decrypt, encrypt, generateApiKey, hashToken, safeEqual, signPayload } from './crypto.util';

describe('crypto utilities', () => {
  it('hashes tokens deterministically and never returns the input', () => {
    const token = 'abc123';
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toHaveLength(64);
  });

  it('encrypts and decrypts with AES-256-GCM', () => {
    const key = 'a'.repeat(64);
    const encrypted = encrypt('super-secret', key);
    expect(encrypted).not.toContain('super-secret');
    expect(decrypt(encrypted, key)).toBe('super-secret');
  });

  it('rejects tampered ciphertext', () => {
    const key = 'a'.repeat(64);
    const encrypted = encrypt('secret', key);
    const lastByte = encrypted.slice(-2);
    const tampered = encrypted.slice(0, -2) + (lastByte === 'ff' ? '00' : 'ff');
    expect(() => decrypt(tampered, key)).toThrow();
  });

  it('generates API keys with a prefix and stores only hashes', () => {
    const { key, prefix, hash } = generateApiKey();
    expect(key).toContain(`crm_${prefix}_`);
    expect(hash).toBe(hashToken(key));
  });

  it('signs payloads with HMAC and compares in constant time', () => {
    const signature = signPayload('{"a":1}', 'secret');
    expect(signature).toBe(signPayload('{"a":1}', 'secret'));
    expect(safeEqual(signature, signPayload('{"a":2}', 'secret'))).toBe(false);
  });
});
