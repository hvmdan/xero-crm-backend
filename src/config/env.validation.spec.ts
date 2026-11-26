import { validateEnvironment } from './env.validation';

describe('validateEnvironment (production)', () => {
  const original = { ...process.env };
  const goodValues = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:strong@db:5432/crm?schema=public',
    REDIS_HOST: 'redis',
    JWT_ACCESS_SECRET: 'a'.repeat(48),
    JWT_REFRESH_SECRET: 'b'.repeat(48),
    WEBHOOK_SIGNING_SECRET: 'c'.repeat(48),
    ENCRYPTION_KEY: '0'.repeat(64),
    FRONTEND_URL: 'https://crm.example.com',
  };

  afterEach(() => {
    process.env = { ...original };
  });

  it('accepts a fully configured production environment', () => {
    Object.assign(process.env, goodValues);
    expect(() => validateEnvironment()).not.toThrow();
  });

  it('rejects development JWT secret defaults', () => {
    Object.assign(process.env, goodValues, { JWT_ACCESS_SECRET: 'dev-access-secret-change-me' });
    expect(() => validateEnvironment()).toThrow(/Insecure configuration/);
  });

  it('rejects identical access and refresh secrets', () => {
    Object.assign(process.env, goodValues, { JWT_REFRESH_SECRET: 'a'.repeat(48) });
    expect(() => validateEnvironment()).toThrow(/must be different/);
  });

  it('rejects a wildcard frontend origin', () => {
    Object.assign(process.env, goodValues, { FRONTEND_URL: '*' });
    expect(() => validateEnvironment()).toThrow(/wildcard/);
  });

  it('rejects the development database password', () => {
    Object.assign(process.env, goodValues, {
      DATABASE_URL: 'postgresql://crm:crm_password@localhost:5432/crm',
    });
    expect(() => validateEnvironment()).toThrow(/development database password/);
  });

  it('rejects example secrets from .env.example', () => {
    Object.assign(process.env, goodValues, {
      JWT_ACCESS_SECRET: 'replace-with-a-long-random-access-secret',
    });
    expect(() => validateEnvironment()).toThrow(/not development or example defaults/);
  });

  it('rejects mixed-case production values so dev fallbacks stay disabled', () => {
    Object.assign(process.env, goodValues, { NODE_ENV: 'Production' });
    expect(() => validateEnvironment()).not.toThrow();
    Object.assign(process.env, { JWT_ACCESS_SECRET: '' });
    expect(() => validateEnvironment()).toThrow(/Missing required environment variables/);
  });

  it('rejects unsupported storage drivers instead of silently storing locally', () => {
    Object.assign(process.env, goodValues, { STORAGE_DRIVER: 's3' });
    expect(() => validateEnvironment()).toThrow(/STORAGE_DRIVER/);
  });

  it('rejects invalid numeric configuration', () => {
    Object.assign(process.env, goodValues, { PORT: 'not-a-port' });
    expect(() => validateEnvironment()).toThrow(/PORT must be an integer/);
    Object.assign(process.env, goodValues, { PORT: '3000', THROTTLE_LIMIT: '0' });
    expect(() => validateEnvironment()).toThrow(/THROTTLE_LIMIT must be an integer/);
  });
});
