/**
 * Fails fast on missing/weak production configuration.
 * Called from main.ts and worker.ts before Nest boots.
 */
const DEV_SECRETS = new Set([
  'dev-access-secret-change-me',
  'dev-refresh-secret-change-me',
  'dev-webhook-secret-change-me',
]);

export function validateEnvironment(): void {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];

  if (isProd) {
    required.push('REDIS_HOST', 'WEBHOOK_SIGNING_SECRET', 'ENCRYPTION_KEY', 'FRONTEND_URL');
  }

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  if (!isProd) return;

  const weak = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'WEBHOOK_SIGNING_SECRET'].filter((key) => {
    const value = process.env[key] ?? '';
    return value.length < 32 || DEV_SECRETS.has(value);
  });
  if (weak.length) {
    throw new Error(
      `Insecure configuration: ${weak.join(', ')} must be at least 32 characters and not development defaults.`,
    );
  }
  if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY ?? '')) {
    throw new Error('ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  if ((process.env.FRONTEND_URL ?? '').includes('*')) {
    throw new Error('FRONTEND_URL must not contain a wildcard in production.');
  }
  if ((process.env.DATABASE_URL ?? '').includes('crm_password')) {
    throw new Error('DATABASE_URL must not use the development database password in production.');
  }
}
