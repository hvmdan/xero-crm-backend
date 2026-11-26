import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const suffix = Date.now().toString().slice(-7);
const password = `Smoke_${Date.now()}Aa1!`;
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};
async function api(path, { method = 'GET', token, body, key } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['x-api-key'] = key;
  const response = await fetch(`${base}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON */ }
  return { status: response.status, data: payload?.data, meta: payload?.meta };
}

const adminLogin = await api('/auth/login', { method: 'POST', body: { email: 'admin@demo.local', password: 'Admin123!' } });
const adminToken = adminLogin.data.accessToken;

const readPerm = await prisma.permission.findUnique({ where: { name: 'customers:read' } });
const role = await api('/roles', { method: 'POST', token: adminToken, body: { name: `READONLY_${suffix}`, permissionIds: [readPerm.id] } });
check('restricted role created', role.status === 201, `status ${role.status}`);
const email = `readonly${suffix}@example.invalid`;
const user = await api('/users', { method: 'POST', token: adminToken, body: { email, password, firstName: 'Read', lastName: 'Only', roleIds: [role.data.id] } });
check('restricted user created', user.status === 201, `status ${user.status}`);

const rawToken = randomBytes(32).toString('hex');
await prisma.emailVerificationToken.create({
  data: {
    tenantId: user.data.tenantId,
    userId: user.data.id,
    tokenHash: createHash('sha256').update(rawToken).digest('hex'),
    expiresAt: new Date(Date.now() + 3600000),
  },
});
check('restricted user verified', (await api('/auth/verify-email', { method: 'POST', body: { token: rawToken } })).status === 201);
const limited = await api('/auth/login', { method: 'POST', body: { email, password } });
const token = limited.data.accessToken;
const profile = await api('/auth/profile', { token });
check('restricted permissions are exactly customers:read', profile.status === 200 && JSON.stringify(profile.data.permissions) === JSON.stringify(['customers:read']), JSON.stringify(profile.data.permissions));

check('read allowed', (await api('/customers?limit=1', { token })).status === 200);
check('write denied', (await api('/customers', { method: 'POST', token, body: { type: 'COMPANY', firstName: 'X' } })).status === 403);
check('users denied', (await api('/users', { token })).status === 403);
check('leads denied', (await api('/leads', { token })).status === 403);
check('audit denied', (await api('/audit-logs', { token })).status === 403);
check('workflows denied', (await api('/workflows', { token })).status === 403);
check('privileged role self-assignment denied', (await api(`/users/${user.data.id}/roles`, { method: 'PATCH', token, body: { roleIds: [] } })).status === 403);
check('permission catalogue mutation denied', (await api('/permissions', { method: 'POST', token, body: { name: '*', resource: '*', action: '*' } })).status === 403);

// API key scopes: customers:read only.
const createdKey = await api('/api-keys', { method: 'POST', token: adminToken, body: { name: `Smoke key ${suffix}`, scopes: ['customers:read'] } });
check('api key created', createdKey.status === 201);
check('api key customers scope allowed', (await api('/external/customers?limit=1', { key: createdKey.data.key })).status === 200);
check('api key leads scope denied', (await api('/external/leads?limit=1', { key: createdKey.data.key })).status === 403);
check('invalid api key denied', (await api('/external/customers', { key: 'not-a-key' })).status === 401);
check('api key revoked', (await api(`/api-keys/${createdKey.data.id}/revoke`, { method: 'POST', token: adminToken })).status === 201);
check('revoked key denied', (await api('/external/customers', { key: createdKey.data.key })).status === 401);

check('restricted user delete', (await api(`/users/${user.data.id}`, { method: 'DELETE', token: adminToken })).status === 200);
check('restricted role delete', (await api(`/roles/${role.data.id}`, { method: 'DELETE', token: adminToken })).status === 200);

const failed = results.filter((r) => !r.ok);
await prisma.$disconnect();
console.log(`RBAC smoke: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
