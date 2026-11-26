import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
const suffix = randomBytes(5).toString('hex');
const results = [];

function check(name, condition, detail = '') {
  const line = `${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`;
  console.log(line);
  results.push({ name, pass: Boolean(condition), detail });
}

async function api(path, { method = 'GET', token, body, form } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(form ? { body: form } : body ? { body: JSON.stringify(body) } : {}),
  });
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON */ }
  return { status: response.status, body: payload };
}

async function setupTenant(prefix) {
  const slug = `${prefix}-${suffix}`;
  const email = `${slug}@example.invalid`;
  const registered = await api('/auth/register', {
    method: 'POST',
    body: { tenantName: `Smoke ${prefix}`, tenantSlug: slug, email, password, firstName: 'Smoke', lastName: 'User' },
  });
  const rawToken = randomBytes(32).toString('hex');
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  const user = await prisma.user.findFirst({ where: { tenantId: tenant.id, email } });
  await prisma.emailVerificationToken.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const verified = await api('/auth/verify-email', { method: 'POST', body: { token: rawToken } });
  check(`verify ${prefix}`, registered.status === 201 && verified.status === 201);
  return { token: registered.body.data.accessToken, tenantId: tenant.id, userId: user.id };
}

const a = await setupTenant('res-a');
const b = await setupTenant('res-b');

async function isolated(label, createPath, payload, resourcePath) {
  const created = await api(createPath, { method: 'POST', token: a.token, body: payload });
  check(`${label}: create in A`, created.status === 201 || created.status === 200, `status ${created.status}`);
  const id = created.body?.data?.id;
  if (!id) return;
  const ownerRead = await api(`${resourcePath}/${id}`, { token: a.token });
  const foreignRead = await api(`${resourcePath}/${id}`, { token: b.token });
  check(`${label}: owner reads`, ownerRead.status === 200, `status ${ownerRead.status}`);
  check(`${label}: tenant B denied`, foreignRead.status === 404, `status ${foreignRead.status}`);
}

const customer = await api('/customers', {
  method: 'POST', token: a.token,
  body: { type: 'COMPANY', companyName: `Isolation Co ${suffix}`, firstName: 'Smoke', lastName: 'Owner' },
});
const customerId = customer.body?.data?.id;
check('customer created for file association', customer.status === 201, `status ${customer.status}`);

await isolated('lead', '/leads', { firstName: 'Smoke', lastName: 'Lead', company: `Co ${suffix}` }, '/leads');
await isolated('task', '/tasks', { title: `Smoke task ${suffix}`, priority: 'HIGH' }, '/tasks');
await isolated('activity', '/activities', { type: 'CALL', subject: `Smoke call ${suffix}` }, '/activities');
await isolated('report', '/reports', { name: `Smoke report ${suffix}`, type: 'SALES_PERFORMANCE', format: 'CSV' }, '/reports');
await isolated('webhook', '/webhooks', { name: `Smoke hook ${suffix}`, url: 'http://127.0.0.1:9999/hook', events: ['lead.created'] }, '/webhooks');

const pipeline = await api('/pipelines', { method: 'POST', token: a.token, body: { name: `Smoke pipeline ${suffix}` } });
const deal = await api('/deals', {
  method: 'POST', token: a.token,
  body: { name: `Smoke deal ${suffix}`, pipelineId: pipeline.body?.data?.id, value: 1234 },
});
check('deal created in A', deal.status === 201, `status ${deal.status}`);
const foreignDeal = deal.body?.data?.id ? await api(`/deals/${deal.body.data.id}`, { token: b.token }) : null;
check('tenant B denied deal', foreignDeal?.status === 404, `status ${foreignDeal?.status}`);

// Multer 2.5 live upload path + tenant isolation for files.
const form = new FormData();
form.append('file', new Blob([Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF')], { type: 'application/pdf' }), 'smoke.pdf');
form.append('entityType', 'customer');
form.append('entityId', customerId ?? '');
const uploaded = await api('/files/upload', { method: 'POST', token: a.token, form });
check('PDF upload with Multer 2.5', uploaded.status === 201, `status ${uploaded.status}`);
const fileId = uploaded.body?.data?.id;
if (fileId) {
  const ownerDownload = await fetch(`${base}/files/${fileId}/download`, { headers: { Authorization: `Bearer ${a.token}` } });
  const foreignDownload = await fetch(`${base}/files/${fileId}/download`, { headers: { Authorization: `Bearer ${b.token}` } });
  check('owner downloads file', ownerDownload.status === 200, `status ${ownerDownload.status}`);
  check('tenant B denied file download', foreignDownload.status === 404, `status ${foreignDownload.status}`);
}

const key = await api('/api-keys', {
  method: 'POST', token: a.token,
  body: { name: `Smoke key ${suffix}`, scopes: ['customers:read'] },
});
check('API key created in A', key.status === 201, `status ${key.status}`);
check('API key plaintext returned once', typeof key.body?.data?.key === 'string' && key.body.data.key.length > 20);
const foreignKey = key.body?.data?.id ? await api(`/api-keys/${key.body.data.id}`, { token: b.token }) : null;
check('tenant B denied API key', foreignKey?.status === 404, `status ${foreignKey?.status}`);

await api('/settings', { method: 'PATCH', token: a.token, body: { settings: { smokeMarker: suffix } } });
const bSettings = await api('/settings', { token: b.token });
check('tenant B settings isolated', bSettings.body?.data?.settings?.smokeMarker !== suffix);

const aUser = await api('/auth/profile', { token: a.token });
const foreignUser = await api(`/users/${aUser.body?.data?.id}`, { token: b.token });
check('tenant B denied user record', foreignUser.status === 404, `status ${foreignUser.status}`);

const notif = await api('/notifications', {
  method: 'POST', token: a.token,
  body: { userId: a.userId, type: 'smoke.test', channel: 'IN_APP', title: `Smoke ${suffix}` },
});
check('notification created in A', notif.status === 201, `status ${notif.status}`);
const notifId = notif.body?.data?.id;
const foreignNotif = notifId ? await api(`/notifications/${notifId}`, { token: b.token }) : null;
check('tenant B denied notification', foreignNotif?.status === 404, `status ${foreignNotif?.status}`);

const failed = results.filter((r) => !r.pass);
await prisma.$disconnect();
console.log(`Resource smoke: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
