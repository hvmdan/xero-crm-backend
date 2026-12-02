import 'dotenv/config';
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const suffix = randomBytes(5).toString('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

async function api(path, { method = 'GET', token, body, form } = {}) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const headers = {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      ...(form ? { body: form } : body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 429) {
      await sleep(2000);
      continue;
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      /* non-JSON */
    }
    return { status: response.status, data: payload?.data, error: payload?.error, message: payload?.message };
  }
  return { status: 429, data: null };
}

let adminToken;
let userToken;
const created = { users: [], teams: [], customers: [], roles: [], fields: [], activities: [], notes: [] };
try {
  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  adminToken = login.data?.accessToken;
  check('admin login', login.status === 201 && Boolean(adminToken));

  const tenantId = (await api('/auth/profile', { token: adminToken })).data?.tenantId;
  const names = [
    'customers:read', 'customers:write', 'contacts:write', 'notes:write', 'tasks:write',
    'activities:write', 'activities:delete', 'notes:write', 'notes:delete', 'settings:read', 'settings:write', 'email:send', 'whatsapp:send', 'files:write',
  ];
  const permissions = await prisma.permission.findMany({ where: { name: { in: names } }, select: { id: true } });
  const role = await api('/roles', {
    method: 'POST',
    token: adminToken,
    body: { name: `W1_${suffix}`, permissionIds: permissions.map((p) => p.id) },
  });
  created.roles.push(role.data?.id);
  check('test role created', role.status === 201);

  const teamA = await api('/teams', { method: 'POST', token: adminToken, body: { name: `W1A-${suffix}` } });
  const teamB = await api('/teams', { method: 'POST', token: adminToken, body: { name: `W1B-${suffix}` } });
  created.teams.push(teamA.data?.id, teamB.data?.id);
  check('two teams created', teamA.status === 201 && teamB.status === 201);

  // Create disposable users directly in the test DB so the smoke does not
  // depend on the email-enqueue path when Redis is unavailable.
  const makeUser = async (label, teamId) => {
    const email = `${label}-${suffix}@example.invalid`;
    const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
    const user = await prisma.user.create({
      data: {
        tenantId,
        email,
        passwordHash: await bcrypt.hash(password, 4),
        firstName: label,
        lastName: 'User',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        roles: { connect: [{ id: role.data.id }] },
        teamMemberships: { create: [{ tenantId, teamId }] },
      },
      select: { id: true, email: true },
    });
    created.users.push(user.id);
    const userLogin = await api('/auth/login', { method: 'POST', body: { email, password } });
    return { ...user, token: userLogin.data?.accessToken };
  };
  const userA = await makeUser('w1a', teamA.data.id);
  const userB = await makeUser('w1b', teamB.data.id);
  userToken = userA.token;
  check('two users created', Boolean(userA.token && userB.token));

  const customerB = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'COMPANY', firstName: 'B', lastName: suffix, companyName: `W1 B ${suffix}`,
      ownerId: userB.id, teamId: teamB.data.id,
    },
  });
  created.customers.push(customerB.data?.id);
  check('restricted customer created', customerB.status === 201);

  const settings = await api('/settings', { token: adminToken });
  const baseSettings = settings.data?.settings ?? {};
  await api('/settings', {
    method: 'PATCH',
    token: adminToken,
    body: { settings: { ...baseSettings, recordVisibility: { mode: 'TEAM' } } },
  });
  await sleep(300);

  const field = await api('/custom-fields', {
    method: 'POST',
    token: adminToken,
    body: { entity: 'CUSTOMER', name: `w1_${suffix}`, label: 'W1 field', type: 'TEXT' },
  });
  created.fields.push(field.data?.id);

  const activity = await api('/activities', {
    method: 'POST',
    token: adminToken,
    body: { customerId: customerB.data.id, type: 'CALL', subject: `W1 activity ${suffix}` },
  });
  created.activities.push(activity.data?.id);
  const note = await api('/notes', {
    method: 'POST',
    token: adminToken,
    body: { customerId: customerB.data.id, content: `W1 note ${suffix}` },
  });
  created.notes.push(note.data?.id);
  check('admin created related records on restricted customer', activity.status === 201 && note.status === 201);

  const mutationAttempts = [
    ['activity update', `/activities/${activity.data?.id}`, 'PATCH', { subject: 'denied' }],
    ['activity delete', `/activities/${activity.data?.id}`, 'DELETE', undefined],
    ['note update', `/notes/${note.data?.id}`, 'PATCH', { content: 'denied' }],
    ['note delete', `/notes/${note.data?.id}`, 'DELETE', undefined],
  ];
  for (const [name, path, method, body] of mutationAttempts) {
    const r = await api(path, { method, token: userToken, body });
    check(`${name} against invisible record denied`, r.status === 404, `status ${r.status} error ${JSON.stringify(r.error ?? '')} message ${JSON.stringify(r.message ?? '')}`);
  }

  const attempts = [
    ['contact', '/contacts', { customerId: customerB.data.id, firstName: 'X' }],
    ['note', '/notes', { customerId: customerB.data.id, content: 'x' }],
    ['task', '/tasks', { customerId: customerB.data.id, title: 'x' }],
    ['activity', '/activities', { customerId: customerB.data.id, type: 'CALL', subject: 'x' }],
  ];
  for (const [name, path, body] of attempts) {
    const r = await api(path, { method: 'POST', token: userToken, body });
    check(`${name} creation against invisible customer denied`, r.status === 400 || r.status === 404, `status ${r.status}`);
  }

  const cf = await api('/custom-fields/values', {
    method: 'POST',
    token: userToken,
    body: { entity: 'CUSTOMER', entityId: customerB.data.id, values: [{ fieldId: field.data.id, value: 'x' }] },
  });
  check('custom-field value write against invisible customer denied', cf.status === 400 || cf.status === 404, `status ${cf.status}`);

  const email = await api('/email/send', {
    method: 'POST',
    token: userToken,
    body: { to: `w1-${suffix}@example.invalid`, subject: 'x', text: 'x', customerId: customerB.data.id },
  });
  check('email link to invisible customer denied', email.status === 404, `status ${email.status}`);

  const whatsapp = await api('/whatsapp/messages', {
    method: 'POST',
    token: userToken,
    body: { to: '+15550101000', content: { body: 'x' }, customerId: customerB.data.id },
  });
  check('WhatsApp link to invisible customer denied', whatsapp.status === 400, `status ${whatsapp.status}`);

  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF')], { type: 'application/pdf' }), 'w1.pdf');
  form.append('entityType', 'customer');
  form.append('entityId', customerB.data.id);
  const upload = await api('/files/upload', { method: 'POST', token: userToken, form });
  check('file upload against invisible customer denied', upload.status === 400 || upload.status === 404, `status ${upload.status}`);

  const ownCustomer = await api('/customers', {
    method: 'POST',
    token: userToken,
    body: { type: 'COMPANY', firstName: 'A', lastName: suffix, companyName: `W1 A ${suffix}` },
  });
  created.customers.push(ownCustomer.data?.id);
  const allowed = await api('/contacts', {
    method: 'POST',
    token: userToken,
    body: { customerId: ownCustomer.data.id, firstName: 'Allowed' },
  });
  check('creation against visible record still works', allowed.status === 201, `status ${allowed.status}`);
} finally {
  if (adminToken) {
    const settings = await api('/settings', { token: adminToken }).catch(() => null);
    if (settings?.data?.settings) {
      await api('/settings', {
        method: 'PATCH',
        token: adminToken,
        body: { settings: { ...settings.data.settings, recordVisibility: { mode: 'ALL' } } },
      }).catch(() => undefined);
    }
    for (const id of created.customers.filter(Boolean)) await api(`/customers/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.fields.filter(Boolean)) await api(`/custom-fields/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.activities.filter(Boolean)) await api(`/activities/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.notes.filter(Boolean)) await api(`/notes/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.users.filter(Boolean)) await api(`/users/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.teams.filter(Boolean)) await api(`/teams/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.roles.filter(Boolean)) await api(`/roles/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
  }
  await prisma.$disconnect();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nPhase W1 related-resource security: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
