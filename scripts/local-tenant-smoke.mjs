import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
const suffix = randomBytes(5).toString('hex');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = 'GET', token, body } = {}) {
  // The auth endpoints are throttled (5/min/IP). Retry when the limiter rejects us
  // so repeated verification runs remain reliable without weakening app security.
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 429) { await sleep(2000); continue; }
    let payload = null;
    try { payload = await response.json(); } catch { /* non-JSON */ }
    return { status: response.status, body: payload };
  }
  return { status: 429, body: null };
}

function check(name, condition, detail = '') {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  if (!condition) process.exitCode = 1;
}

async function register(slug) {
  const email = `${slug}@example.invalid`;
  const result = await api('/auth/register', {
    method: 'POST',
    body: {
      tenantName: `Smoke ${slug}`,
      tenantSlug: slug,
      email,
      password,
      firstName: 'Smoke',
      lastName: 'User',
    },
  });
  check(`register ${slug}`, result.status === 201, `status ${result.status}`);

  // Disposable test-only verification: create a known token, then consume it through the real API.
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) throw new Error(`Registration for ${slug} did not create a tenant.`);
  const user = await prisma.user.findFirst({ where: { tenantId: tenant.id, email } });
  await prisma.emailVerificationToken.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const verified = await api('/auth/verify-email', { method: 'POST', body: { token: rawToken } });
  check(`verify ${slug}`, verified.status === 201, `status ${verified.status}`);
  return result.body?.data?.accessToken;
}

const aToken = await register(`smoke-a-${suffix}`);
await sleep(500);
const bToken = await register(`smoke-b-${suffix}`);

const created = await api('/customers', {
  method: 'POST',
  token: aToken,
  body: { type: 'COMPANY', companyName: `Smoke Co ${suffix}`, firstName: 'Smoke', lastName: 'Owner' },
});
check('tenant A creates customer', created.status === 201, `status ${created.status}`);
const customerId = created.body?.data?.id;

const aRead = await api(`/customers/${customerId}`, { token: aToken });
check('tenant A reads own customer', aRead.status === 200, `status ${aRead.status}`);

const bRead = await api(`/customers/${customerId}`, { token: bToken });
check('tenant B cannot read tenant A customer', bRead.status === 404, `status ${bRead.status}`);

const bDelete = await api(`/customers/${customerId}`, { method: 'DELETE', token: bToken });
check('tenant B cannot delete tenant A customer', bDelete.status === 404, `status ${bDelete.status}`);

const bUsers = await api('/users', { token: bToken });
check('tenant B lists users', bUsers.status === 200, `status ${bUsers.status}`);

const unauth = await api('/customers');
check('unauthenticated request rejected', unauth.status === 401, `status ${unauth.status}`);

await prisma.$disconnect();
console.log('Tenant smoke test finished. No secrets printed.');
