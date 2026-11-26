import 'dotenv/config';
import { readFileSync } from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const root = process.cwd();
const compose = yaml.load(readFileSync(path.join(root, 'docker-compose.yml'), 'utf8'));
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

for (const service of ['migrate', 'app', 'worker']) {
  const url = String(compose.services[service]?.environment?.DATABASE_URL ?? '');
  check(`${service} uses the postgres service host`, url.includes('@postgres:5432/') && !url.includes('@localhost'), url.replace(/:[^:@/]+@/, ':***@'));
}
for (const service of ['app', 'worker']) {
  check(`${service} targets the mailhog container`, compose.services[service]?.environment?.MAIL_HOST === 'mailhog');
  check(
    `${service} waits for migrations to complete`,
    compose.services[service]?.depends_on?.migrate?.condition === 'service_completed_successfully',
  );
}

check('migrations run by default', !Array.isArray(compose.services.migrate?.profiles), JSON.stringify(compose.services.migrate?.profiles ?? []));
check(
  'Redis healthcheck authenticates when a password is configured',
  JSON.stringify(compose.services.redis?.healthcheck?.test).includes('REDISCLI_AUTH'),
);
check('worker does not inherit the API healthcheck', compose.services.worker?.healthcheck?.disable === true);
check('API healthcheck has a startup grace period', Boolean(compose.services.app?.healthcheck?.start_period));

const healthSource = readFileSync(path.join(root, 'src/health/health.controller.ts'), 'utf8');
check('health endpoint fails closed when a dependency is down', healthSource.includes('ServiceUnavailableException') && healthSource.includes('!database || !cache'));

const validationSource = readFileSync(path.join(root, 'src/config/env.validation.ts'), 'utf8');
check('env validation rejects example secrets', validationSource.includes('PLACEHOLDER_PATTERN'));
check('env validation rejects unsupported storage drivers', validationSource.includes('STORAGE_DRIVER'));
check('env validation checks numeric settings', validationSource.includes('assertInteger'));

const mainSource = readFileSync(path.join(root, 'src/main.ts'), 'utf8');
check('API registers graceful shutdown signals', mainSource.includes('registerShutdownSignals'));
check('API trims CORS origins', mainSource.includes('parseAllowedOrigins'));

const emailSource = readFileSync(path.join(root, 'src/email/email.service.ts'), 'utf8');
check(
  'SMTP transport has bounded timeouts',
  ['connectionTimeout', 'greetingTimeout', 'socketTimeout'].every((key) => emailSource.includes(key)),
);
const whatsappSource = readFileSync(path.join(root, 'src/whatsapp/whatsapp.service.ts'), 'utf8');
check('WhatsApp requests have an abort timeout', whatsappSource.includes('AbortSignal.timeout'));
const webhookSource = readFileSync(path.join(root, 'src/webhooks/webhooks.service.ts'), 'utf8');
check(
  'manual retry failure is persisted',
  webhookSource.includes('Retry enqueue failed'),
);
const seedSource = readFileSync(path.join(root, 'prisma/seed.ts'), 'utf8');
check(
  'seed output does not print the admin password',
  !/console\.log\([^)]*password:\s*\$\{password\}/s.test(seedSource),
);
const cronSource = readFileSync(path.join(root, 'scripts/backup.cron'), 'utf8');
check('example cron does not hardcode a database password', !cronSource.includes('crm_password'));

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase S static configuration checks: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length) process.exitCode = 1;
