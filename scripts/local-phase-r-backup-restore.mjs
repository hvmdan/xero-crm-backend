import 'dotenv/config';
import { execFileSync } from 'child_process';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { randomBytes } from 'crypto';

const bin = 'C:\\Program Files\\PostgreSQL\\19\\bin';
const url = new URL(process.env.DATABASE_URL);
const connection = {
  host: url.hostname,
  port: url.port || '5432',
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database: decodeURIComponent(url.pathname.slice(1)),
};
const env = { ...process.env, PGPASSWORD: connection.password, PGOPTIONS: '-c search_path=public' };
const common = ['-h', connection.host, '-p', connection.port, '-U', connection.user, '-w'];
const restoreDb = `${connection.database}_phase_r_restore_${randomBytes(3).toString('hex')}`;
const dumpDir = mkdtempSync(path.join(tmpdir(), 'crm-phase-r-backup-'));
const dumpFile = path.join(dumpDir, 'crm.dump');
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};
const run = (tool, args) => execFileSync(path.join(bin, tool), args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const tables = ['Tenant', 'User', 'Customer', 'Lead', 'Deal', 'CustomField', 'Webhook', 'Report', 'EmailMessage'];
const countQuery = `SELECT ${tables.map((table) => `(SELECT count(*) FROM public."${table}")`).join(', ')};`;
const counts = (database) =>
  run('psql', [...common, '-d', database, '-tAc', countQuery])
    .trim()
    .split('|')
    .map((value) => Number(value.trim()));

let created = false;
try {
  run('createdb', [...common, restoreDb]);
  created = true;
  check('disposable restore database created', true, restoreDb);

  run('pg_dump', [...common, '-d', connection.database, '-Fc', '--no-owner', '--no-privileges', '-f', dumpFile]);
  check('custom-format backup dumped', true, 'pg_dump -Fc');

  run('pg_restore', [...common, '-d', restoreDb, '--clean', '--if-exists', '--no-owner', '--no-privileges', dumpFile]);
  check('backup restored into disposable database', true, 'pg_restore --clean --if-exists');

  const source = counts(connection.database);
  const restored = counts(restoreDb);
  check('row count query returned all tables', source.length === tables.length && restored.length === tables.length);
  tables.forEach((table, index) => {
    check(`row counts match: ${table}`, source[index] === restored[index], `source ${source[index]} restored ${restored[index]}`);
  });
  console.log(`Backup artifact: ${dumpFile}`);
} finally {
  if (created) run('dropdb', [...common, '--if-exists', restoreDb]);
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase R backup/restore checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
