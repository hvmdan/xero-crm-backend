/**
 * Fails fast on missing/weak/misparsed configuration.
 * Called from main.ts and worker.ts before Nest boots.
 */
const DEV_SECRETS = new Set([
  'dev-access-secret-change-me',
  'dev-refresh-secret-change-me',
  'dev-webhook-secret-change-me',
  'replace-with-a-long-random-access-secret',
  'replace-with-a-different-long-random-refresh-secret',
  'replace-with-random-webhook-signing-secret',
]);

const PLACEHOLDER_PATTERN = /(change[-_]?me|replace[-_]?with|placeholder|your[-_])/i;

/** Production is matched case-insensitively so a typo cannot silently enable dev fallbacks. */
export function isProductionEnvironment(): boolean {
  return (process.env.NODE_ENV ?? 'development').trim().toLowerCase() === 'production';
}

function assertInteger(name: string, min: number, max = Number.MAX_SAFE_INTEGER): void {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
}

function validateNumericSettings(): void {
  assertInteger('PORT', 1, 65535);
  assertInteger('BCRYPT_ROUNDS', 4, 31);
  assertInteger('REDIS_PORT', 1, 65535);
  assertInteger('REDIS_DB', 0, 15);
  assertInteger('THROTTLE_TTL', 1);
  assertInteger('THROTTLE_LIMIT', 1);
  assertInteger('MAIL_PORT', 1, 65535);
  assertInteger('STORAGE_MAX_FILE_SIZE', 1);
  assertInteger('WORKER_CONCURRENCY', 1);
}

function validateProviderSelection(): void {
  const storageDriver = (process.env.STORAGE_DRIVER ?? 'local').trim().toLowerCase();
  if (storageDriver !== 'local') {
    throw new Error(`STORAGE_DRIVER "${storageDriver}" is unsupported; only "local" is implemented.`);
  }
  const mailDriver = (process.env.MAIL_DRIVER ?? 'smtp').trim().toLowerCase();
  if (!['smtp', 'json'].includes(mailDriver)) {
    throw new Error(`MAIL_DRIVER "${mailDriver}" must be "smtp" or "json".`);
  }
  const throttleStorage = (process.env.THROTTLE_STORAGE ?? 'memory').trim().toLowerCase();
  if (!['memory', 'redis'].includes(throttleStorage)) {
    throw new Error(`THROTTLE_STORAGE "${throttleStorage}" must be "memory" or "redis".`);
  }
  const trustProxy = (process.env.TRUST_PROXY ?? 'false').trim();
  if (!/^(false|true|\d+|[0-9a-fA-F.:,/]+)$/.test(trustProxy)) {
    throw new Error('TRUST_PROXY must be false, true, a hop count or a comma-separated proxy list.');
  }
}

export function validateEnvironment(): void {
  const isProd = isProductionEnvironment();
  const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];

  if (isProd) {
    required.push('REDIS_HOST', 'WEBHOOK_SIGNING_SECRET', 'ENCRYPTION_KEY', 'FRONTEND_URL');
  }

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  validateNumericSettings();
  validateProviderSelection();

  if (!isProd) return;

  const weak = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'WEBHOOK_SIGNING_SECRET'].filter((key) => {
    const value = process.env[key] ?? '';
    return (
      value.length < 32 ||
      DEV_SECRETS.has(value) ||
      PLACEHOLDER_PATTERN.test(value)
    );
  });
  if (weak.length) {
    throw new Error(
      `Insecure configuration: ${weak.join(', ')} must be at least 32 characters and not development or example defaults.`,
    );
  }
  if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY ?? '')) {
    throw new Error('ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  if (/replace[-_]?with|placeholder/i.test(process.env.ENCRYPTION_KEY ?? '')) {
    throw new Error('ENCRYPTION_KEY must not be an example placeholder.');
  }
  if ((process.env.FRONTEND_URL ?? '').includes('*')) {
    throw new Error('FRONTEND_URL must not contain a wildcard in production.');
  }
  if ((process.env.DATABASE_URL ?? '').includes('crm_password')) {
    throw new Error('DATABASE_URL must not use the development database password in production.');
  }
  if ((process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS ?? '').trim().toLowerCase() === 'true') {
    throw new Error('WEBHOOK_ALLOW_PRIVATE_HOSTS must not be enabled in production (SSRF risk).');
  }
}
