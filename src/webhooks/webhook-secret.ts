import { decrypt, encrypt } from '@/common/utils/crypto.util';

const SEALED_PREFIX = 'enc:v1:';

/** Stores a webhook signing secret encrypted; keeps a recognizable envelope for rotation. */
export function sealWebhookSecret(secret: string, keyHex: string): string {
  if (!keyHex) throw new Error('Encryption key is required to store webhook secrets.');
  return `${SEALED_PREFIX}${encrypt(secret, keyHex)}`;
}

/**
 * Reads sealed and legacy plaintext secrets. Legacy support avoids breaking
 * subscriptions created before encryption was introduced; any write re-seals.
 */
export function openWebhookSecret(stored: string, keyHex: string): string {
  if (!stored.startsWith(SEALED_PREFIX)) return stored;
  if (!keyHex) throw new Error('Encryption key is required to read sealed webhook secrets.');
  return decrypt(stored.slice(SEALED_PREFIX.length), keyHex);
}
