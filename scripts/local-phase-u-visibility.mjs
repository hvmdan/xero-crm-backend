import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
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

async function api(path, { method = 'GET', token, body } = {}) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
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
    return { status: response.status, data: payload?.data, error: payload?.error };
  }
  return { status: 429, data: null };
}

let adminToken;
let userA;
let userB;
const created = { users: [], teams: [], customers: [], roles: [] };
try {
  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  adminToken = login.data?.accessToken;
  check('admin login', login.status === 201 && Boolean(adminToken), `status ${login.status}`);

  const tenantId = (await api('/auth/profile', { token: adminToken })).data?.tenantId;
  const permissions = await prisma.permission.findMany({
    where: { name: { in: ['customers:read', 'customers:write', 'settings:read', 'settings:write'] } },
    select: { id: true },
  });
  const roleResponse = await api('/roles', {
    method: 'POST',
    token: adminToken,
    body: { name: `PHASE_U_${suffix}`, permissionIds: permissions.map((permission) => permission.id) },
  });
  if (roleResponse.data?.id) created.roles.push(roleResponse.data.id);
  const role = { id: roleResponse.data?.id };
  check('test role with permissions created', roleResponse.status === 201, `status ${roleResponse.status}`);
  const teamA = await api('/teams', { method: 'POST', token: adminToken, body: { name: `Team A ${suffix}` } });
  const teamB = await api('/teams', { method: 'POST', token: adminToken, body: { name: `Team B ${suffix}` } });
  created.teams.push(teamA.data?.id, teamB.data?.id);
  check('two teams created', teamA.status === 201 && teamB.status === 201, `${teamA.status}/${teamB.status}`);

  const makeUser = async (label, teamId) => {
    const email = `${label}-${suffix}@example.invalid`;
    const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
    const createdUser = await api('/users', {
      method: 'POST',
      token: adminToken,
      body: { email, password, firstName: label, lastName: 'User', roleIds: role ? [role.id] : [], teamIds: [teamId] },
    });
    created.users.push(createdUser.data?.id);
    const raw = randomBytes(32).toString('hex');
    await prisma.emailVerificationToken.create({
      data: {
        tenantId,
        userId: createdUser.data.id,
        tokenHash: createHash('sha256').update(raw).digest('hex'),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await api('/auth/verify-email', { method: 'POST', body: { token: raw } });
    const userLogin = await api('/auth/login', { method: 'POST', body: { email, password } });
    const stored = await prisma.user.findUnique({ where: { id: createdUser.data?.id }, select: { status: true, emailVerifiedAt: true } });
    check(`${label} login`, userLogin.status === 201, `status ${userLogin.status} userStatus ${stored?.status} verified ${Boolean(stored?.emailVerifiedAt)}`);
    return { ...createdUser.data, token: userLogin.data?.accessToken };
  };
  userA = await makeUser('alice', teamA.data.id);
  userB = await makeUser('bob', teamB.data.id);
  check('two team users created and verified', Boolean(userA.token && userB.token));

  const customerA = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'COMPANY',
      firstName: 'A',
      lastName: suffix,
      companyName: `Owner A ${suffix}`,
      ownerId: userA.id,
      teamId: teamA.data.id,
    },
  });
  const customerB = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'COMPANY',
      firstName: 'B',
      lastName: suffix,
      companyName: `Owner B ${suffix}`,
      ownerId: userB.id,
      teamId: teamB.data.id,
    },
  });
  created.customers.push(customerA.data?.id, customerB.data?.id);
  check('two owned customers created', customerA.status === 201 && customerB.status === 201);

  const currentSettings = await api('/settings', { token: adminToken });
  const baseSettings = currentSettings.data?.settings ?? {};
  const setMode = async (mode) =>
    api('/settings', {
      method: 'PATCH',
      token: adminToken,
      body: { settings: { ...baseSettings, recordVisibility: { mode } } },
    });

  const allBefore = await api('/customers?limit=100', { token: userA.token });
  check('default ALL mode shows tenant-wide customers', allBefore.status === 200 && (allBefore.data ?? []).some((c) => c.id === customerB.data.id), `status ${allBefore.status} count ${(allBefore.data ?? []).length}`);

  const teamMode = await setMode('TEAM');
  check('admin enables TEAM mode', teamMode.status === 200, `status ${teamMode.status}`);
  await sleep(300);

  const listA = await api('/customers?limit=100', { token: userA.token });
  const listB = await api('/customers?limit=100', { token: userB.token });
  const adminList = await api('/customers?limit=100', { token: adminToken });
  check('user A sees only own/team records', listA.status === 200 && (listA.data ?? []).some((c) => c.id === customerA.data.id) && !(listA.data ?? []).some((c) => c.id === customerB.data.id));
  check('user B sees only own/team records', listB.status === 200 && (listB.data ?? []).some((c) => c.id === customerB.data.id) && !(listB.data ?? []).some((c) => c.id === customerA.data.id));
  check('admin still sees all records', adminList.status === 200 && (adminList.data ?? []).some((c) => c.id === customerA.data.id) && (adminList.data ?? []).some((c) => c.id === customerB.data.id));

  const denied = await api(`/customers/${customerB.data.id}`, { token: userA.token });
  check('restricted record details return 404', denied.status === 404, `status ${denied.status}`);
  const search = await api(`/customers?search=Owner%20B&limit=100`, { token: userA.token });
  check('search respects visibility', search.status === 200 && !(search.data ?? []).some((c) => c.id === customerB.data.id));

  const nonAdminPatch = await api('/settings', {
    method: 'PATCH',
    token: userA.token,
    body: { settings: { ...baseSettings, recordVisibility: { mode: 'ALL' } } },
  });
  check('non-admin cannot change visibility mode', nonAdminPatch.status === 403, `status ${nonAdminPatch.status}`);

  await setMode('ALL');
  const restored = await api('/customers?limit=100', { token: userA.token });
  check('ALL mode restores tenant-wide access', restored.status === 200 && (restored.data ?? []).some((c) => c.id === customerB.data.id));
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
    for (const id of created.users.filter(Boolean)) await api(`/users/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.teams.filter(Boolean)) await api(`/teams/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
    for (const id of created.roles.filter(Boolean)) await api(`/roles/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
  }
  await prisma.$disconnect();
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase U visibility checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
