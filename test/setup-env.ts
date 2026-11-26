process.env.NODE_ENV = 'test';
// Matches docker-compose.yml defaults (crm / crm_password / crm).
process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://crm:crm_password@localhost:5432/crm?schema=public';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'test-refresh-secret-at-least-32-characters-long';
process.env.WEBHOOK_SIGNING_SECRET = process.env.WEBHOOK_SIGNING_SECRET ?? 'test-webhook-secret';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY ?? '0'.repeat(64);
process.env.MAIL_DRIVER = 'json';
