import 'dotenv/config';
import { createHash, createHmac, randomBytes } from 'crypto';
import { createRequire } from 'module';
import http from 'http';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const requireFromFrontend = createRequire(
  'C:/Users/BEST BUY COMPUTERS/OneDrive/Pictures/Desktop/web/crm-frontend/package.json',
);
const { io } = requireFromFrontend('socket.io-client');
const { authenticator } = createRequire(import.meta.url)('otplib');

const base = process.env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const socketBase = base.replace(/\/api\/v1\/?$/, '');
const suffix = randomBytes(5).toString('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const created = { customerIds: [], fieldIds: [], webhookIds: [] };
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

async function api(path, { method = 'GET', token, body, headers = {}, raw = false, baseUrl = base } = {}) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: raw ? body : JSON.stringify(body) } : {}),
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
    return { status: response.status, data: payload?.data, error: payload?.error, payload };
  }
  return { status: 429, data: null, error: 'Throttled', payload: null };
}

async function registerTenant(label) {
  const slug = `${label}-${suffix}`;
  const email = `${slug}@example.invalid`;
  const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
  const r = await api('/auth/register', {
    method: 'POST',
    body: {
      tenantName: `Phase R ${label}`,
      tenantSlug: slug,
      email,
      password,
      firstName: 'Phase',
      lastName: 'R',
    },
  });
  check(`register ${label}`, r.status === 201, `status ${r.status}`);
  if (r.status !== 201) throw new Error(`Registration failed for ${label}`);
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  const user = tenant
    ? await prisma.user.findFirst({ where: { tenantId: tenant.id, email } })
    : null;
  if (!tenant || !user) throw new Error(`Registration rows missing for ${label}`);
  const rawToken = randomBytes(32).toString('hex');
  await prisma.emailVerificationToken.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const verified = await api('/auth/verify-email', { method: 'POST', body: { token: rawToken } });
  check(`verify email ${label}`, verified.status === 201, `status ${verified.status}`);
  return {
    tenantId: tenant.id,
    userId: user.id,
    email,
    password,
    accessToken: r.data.accessToken,
    refreshToken: r.data.refreshToken,
  };
}

async function socketAttempt(token, waitMs = 2500) {
  const socket = io(`${socketBase}/notifications`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    timeout: 5000,
  });
  const state = { connected: false, rejected: false, disconnected: false, events: [] };
  socket.on('connect', () => {
    state.connected = true;
  });
  socket.on('notification', (payload) => state.events.push(payload));
  socket.on('connect_error', () => {
    state.rejected = true;
  });
  socket.on('disconnect', () => {
    state.disconnected = true;
  });
  await sleep(waitMs);
  state.connected = socket.connected;
  return { socket, state };
}

let tenantA;
let tenantD;
let adminToken;
const sockets = [];

try {
  // ---------------------------------------------------------------- setup ---
  const adminLogin = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  adminToken = adminLogin.data?.accessToken;
  check('demo admin login', adminLogin.status === 201 && Boolean(adminToken), `status ${adminLogin.status}`);

  tenantA = await registerTenant('phase-r-a');
  const userBEmail = `phase-r-b-${suffix}@example.invalid`;
  const userBPassword = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
  const userB = await api('/users', {
    method: 'POST',
    token: tenantA.accessToken,
    body: { email: userBEmail, password: userBPassword, firstName: 'Notify', lastName: 'Target' },
  });
  check('second tenant user created', userB.status === 201, `status ${userB.status}`);
  const rawB = randomBytes(32).toString('hex');
  await prisma.emailVerificationToken.create({
    data: {
      tenantId: tenantA.tenantId,
      userId: userB.data.id,
      tokenHash: createHash('sha256').update(rawB).digest('hex'),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  await api('/auth/verify-email', { method: 'POST', body: { token: rawB } });
  const loginB = await api('/auth/login', { method: 'POST', body: { email: userBEmail, password: userBPassword } });
  check('second tenant user login', loginB.status === 201 && Boolean(loginB.data?.accessToken), `status ${loginB.status}`);

  const apiKey = await api('/api-keys', {
    method: 'POST',
    token: tenantA.accessToken,
    body: { name: `phase-r-key-${suffix}`, scopes: ['customers:read'] },
  });
  check('tenant API key created', apiKey.status === 201 && Boolean(apiKey.data?.key), `status ${apiKey.status}`);
  const externalBefore = await api('/external/customers?limit=1', {
    headers: { 'x-api-key': apiKey.data?.key },
  });
  check('active tenant API key accepted', externalBefore.status === 200, `status ${externalBefore.status}`);

  // ------------------------------------------------ notification isolation ---
  const adminSocket = await socketAttempt(tenantA.accessToken);
  const targetSocket = await socketAttempt(loginB.data?.accessToken);
  sockets.push(adminSocket.socket, targetSocket.socket);
  check('socket for tenant admin connected', adminSocket.state.connected && !adminSocket.state.rejected);
  check('socket for second user connected', targetSocket.state.connected && !targetSocket.state.rejected);

  const notification = await api('/notifications', {
    method: 'POST',
    token: tenantA.accessToken,
    body: {
      userId: userB.data.id,
      type: 'phase.r.private',
      channel: 'IN_APP',
      title: `Phase R private ${suffix}`,
      body: 'Private notification isolation check',
    },
  });
  check('private notification created', notification.status === 201, `status ${notification.status}`);
  await sleep(1500);
  check('target user received private notification', targetSocket.state.events.length === 1, `events ${targetSocket.state.events.length}`);
  check(
    'private notification not broadcast to tenant admin',
    adminSocket.state.events.length === 0,
    `events ${adminSocket.state.events.length}`,
  );

  // ------------------------------------------------------------- suspension ---
  const existingDisconnect = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 70000);
    adminSocket.socket.once('disconnect', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  await prisma.tenant.update({ where: { id: tenantA.tenantId }, data: { status: 'SUSPENDED' } });
  await sleep(300);
  const suspendedAccess = await api('/customers?limit=1', { token: tenantA.accessToken });
  check('suspended tenant access token rejected', suspendedAccess.status === 401, `status ${suspendedAccess.status}`);
  const suspendedLogin = await api('/auth/login', {
    method: 'POST',
    body: { email: tenantA.email, password: tenantA.password },
  });
  check('suspended tenant login rejected', suspendedLogin.status === 401, `status ${suspendedLogin.status}`);
  const suspendedRefresh = await api('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: tenantA.refreshToken },
  });
  check('suspended tenant refresh rejected', suspendedRefresh.status === 401, `status ${suspendedRefresh.status}`);
  const suspendedKey = await api('/external/customers?limit=1', {
    headers: { 'x-api-key': apiKey.data?.key },
  });
  check('suspended tenant API key rejected', suspendedKey.status === 401, `status ${suspendedKey.status}`);
  const suspendedSocket = await socketAttempt(tenantA.accessToken, 3000);
  sockets.push(suspendedSocket.socket);
  check(
    'suspended tenant new socket rejected',
    !suspendedSocket.state.connected,
    `connected ${suspendedSocket.state.connected}`,
  );

  // ---------------------------------------------------------- custom fields ---
  console.log('\n--- CUSTOM FIELDS (all 11 types) ---');
  const customer = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: { type: 'COMPANY', firstName: 'Phase', lastName: 'R', companyName: `Phase R Co ${suffix}` },
  });
  check('custom-field target customer created', customer.status === 201, `status ${customer.status}`);
  created.customerIds.push(customer.data?.id);

  const fieldSpecs = [
    ['TEXT', 'text', {}],
    ['TEXTAREA', 'textarea', {}],
    ['NUMBER', 'number', {}],
    ['DATE', 'date', {}],
    ['DATETIME', 'datetime', {}],
    ['BOOLEAN', 'boolean', {}],
    ['SELECT', 'select', { options: ['A', 'B'] }],
    ['MULTISELECT', 'multiselect', { options: ['A', 'B'] }],
    ['EMAIL', 'email', {}],
    ['PHONE', 'phone', {}],
    ['URL', 'url', {}],
  ];
  const fields = {};
  for (const [type, key, extra] of fieldSpecs) {
    const field = await api('/custom-fields', {
      method: 'POST',
      token: adminToken,
      body: {
        entity: 'CUSTOMER',
        name: `phase_r_${key}_${suffix}`,
        label: `Phase R ${key} ${suffix}`,
        type,
        ...extra,
      },
    });
    check(`custom field create ${type}`, field.status === 201, `status ${field.status}`);
    if (field.data?.id) {
      fields[key] = field.data.id;
      created.fieldIds.push(field.data.id);
    }
  }
  check(
    'all 11 custom field types created',
    Object.keys(fields).length === 11,
    `created ${Object.keys(fields).length}`,
  );

  const validValues = [
    [fields.text, 'phase-r-text'],
    [fields.textarea, 'phase-r textarea value'],
    [fields.number, '42.5'],
    [fields.date, '2026-11-26'],
    [fields.datetime, '2026-11-26T10:30:00Z'],
    [fields.boolean, true],
    [fields.select, 'A'],
    [fields.multiselect, ['A', 'B']],
    [fields.email, 'phase-r@example.invalid'],
    [fields.phone, '+1 555 010 9999'],
    [fields.url, 'https://example.com/phase-r'],
  ];
  const setAll = await api('/custom-fields/values', {
    method: 'POST',
    token: adminToken,
    body: {
      entity: 'CUSTOMER',
      entityId: customer.data?.id,
      values: validValues.map(([fieldId, value]) => ({ fieldId, value })),
    },
  });
  check('valid values accepted for all 11 types', setAll.status === 201, `status ${setAll.status}`);
  const readValues = await api(`/custom-fields/values/CUSTOMER/${customer.data?.id}`, { token: adminToken });
  const readJson = JSON.stringify(readValues.data ?? []);
  check(
    'all custom values persisted',
    readValues.status === 200 &&
      ['phase-r-text', 'phase-r@example.invalid', 'https://example.com/phase-r', '42.5'].every((v) =>
        readJson.includes(v),
      ),
    `status ${readValues.status}`,
  );

  const invalidValues = [
    ['TEXT', fields.text, 123],
    ['TEXTAREA', fields.textarea, 123],
    ['NUMBER', fields.number, 'not-a-number'],
    ['DATE', fields.date, '2026-02-31'],
    ['DATETIME', fields.datetime, 'not-a-date-time'],
    ['BOOLEAN', fields.boolean, 'yes'],
    ['SELECT', fields.select, 'Z'],
    ['MULTISELECT', fields.multiselect, ['Z']],
    ['EMAIL', fields.email, 'not-an-email'],
    ['PHONE', fields.phone, 'abc'],
    ['URL', fields.url, 'javascript:alert(1)'],
  ];
  let rejected = 0;
  for (const [type, fieldId, value] of invalidValues) {
    const r = await api('/custom-fields/values', {
      method: 'POST',
      token: adminToken,
      body: { entity: 'CUSTOMER', entityId: customer.data?.id, values: [{ fieldId, value }] },
    });
    const ok = r.status === 400;
    if (ok) rejected += 1;
    check(`invalid ${type} value rejected`, ok, `status ${r.status}`);
  }
  check('all 11 invalid values rejected', rejected === 11, `rejected ${rejected}`);

  const noOptions = await api('/custom-fields', {
    method: 'POST',
    token: adminToken,
    body: { entity: 'CUSTOMER', name: `phase_r_noopts_${suffix}`, label: 'No opts', type: 'SELECT' },
  });
  check('select without options rejected', noOptions.status === 400, `status ${noOptions.status}`);
  const duplicateOptions = await api('/custom-fields', {
    method: 'POST',
    token: adminToken,
    body: {
      entity: 'CUSTOMER',
      name: `phase_r_dupopt_${suffix}`,
      label: 'Dup opts',
      type: 'SELECT',
      options: ['A', 'A'],
    },
  });
  check('duplicate select options rejected', duplicateOptions.status === 400, `status ${duplicateOptions.status}`);
  const badDefault = await api('/custom-fields', {
    method: 'POST',
    token: adminToken,
    body: {
      entity: 'CUSTOMER',
      name: `phase_r_baddefault_${suffix}`,
      label: 'Bad default',
      type: 'NUMBER',
      defaultValue: 'not-a-number',
    },
  });
  check('invalid custom-field default rejected', badDefault.status === 400, `status ${badDefault.status}`);
  const moveEntity = await api(`/custom-fields/${fields.text}`, {
    method: 'PATCH',
    token: adminToken,
    body: { entity: 'LEAD' },
  });
  check('custom field entity move rejected', moveEntity.status === 400, `status ${moveEntity.status}`);
  const duplicateField = await api('/custom-fields', {
    method: 'POST',
    token: adminToken,
    body: {
      entity: 'CUSTOMER',
      name: `phase_r_text_${suffix}`,
      label: 'Duplicate name',
      type: 'TEXT',
    },
  });
  check('duplicate custom field name rejected', [400, 409].includes(duplicateField.status), `status ${duplicateField.status}`);

  // --------------------------------------------------------------- webhooks ---
  console.log('\n--- WEBHOOKS ---');
  const badUrl = await api('/webhooks', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Bad URL', url: 'http://user:pass@127.0.0.1:9878/hook', events: ['lead.created'] },
  });
  check('webhook URL with embedded credentials rejected', badUrl.status === 400, `status ${badUrl.status}`);
  const badProtocol = await api('/webhooks', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Bad protocol', url: 'file:///tmp/hook', events: ['lead.created'] },
  });
  check('non-http webhook URL rejected', badProtocol.status === 400, `status ${badProtocol.status}`);
  const noEvents = await api('/webhooks', {
    method: 'POST',
    token: adminToken,
    body: { name: 'No events', url: 'http://127.0.0.1:9878/hook', events: [] },
  });
  check('webhook without events rejected', noEvents.status === 400, `status ${noEvents.status}`);

  const received = [];
  const receiver = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      received.push({ body, signature: req.headers['x-crm-signature'], event: req.headers['x-crm-event'] });
      res.writeHead(200);
      res.end('ok');
    });
  });
  await new Promise((resolve) => receiver.listen(9878, '127.0.0.1', resolve));

  const hookSecret = `phase-r-secret-${randomBytes(24).toString('hex')}`;
  const hook = await api('/webhooks', {
    method: 'POST',
    token: adminToken,
    body: {
      name: `Phase R hook ${suffix}`,
      url: 'http://127.0.0.1:9878/hook',
      events: ['customer.created', 'phase.r.inbound'],
      secret: hookSecret,
    },
  });
  check('webhook created', hook.status === 201, `status ${hook.status}`);
  created.webhookIds.push(hook.data?.id);
  const hookRead = await api(`/webhooks/${hook.data?.id}`, { token: adminToken });
  check('webhook read does not expose secret', !JSON.stringify(hookRead.data ?? {}).includes(hookSecret));

  const customer2 = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: { type: 'COMPANY', firstName: 'Hook', lastName: suffix },
  });
  created.customerIds.push(customer2.data?.id);
  let delivered = null;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    if (received.length) break;
  }
  check('active webhook delivered', received.length === 1, `requests ${received.length}`);
  check(
    'webhook signature valid',
    received[0]
      ? createHmac('sha256', hookSecret).update(received[0].body).digest('hex') === received[0].signature
      : false,
  );
  let deliveries = await api(`/webhooks/deliveries?webhookId=${hook.data?.id}&limit=10`, { token: adminToken });
  const activeDeliveryCount = deliveries.meta?.total ?? deliveries.data?.length ?? 0;
  check('active delivery logged', activeDeliveryCount >= 1, `count ${activeDeliveryCount}`);

  const deactivate = await api(`/webhooks/${hook.data?.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'INACTIVE' },
  });
  check('webhook deactivated', deactivate.status === 200 && deactivate.data?.status === 'INACTIVE');
  const customer3 = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: { type: 'COMPANY', firstName: 'Inactive', lastName: suffix },
  });
  created.customerIds.push(customer3.data?.id);
  await sleep(3000);
  deliveries = await api(`/webhooks/deliveries?webhookId=${hook.data?.id}&limit=10`, { token: adminToken });
  check(
    'inactive webhook receives no new delivery',
    (deliveries.meta?.total ?? deliveries.data?.length ?? 0) === activeDeliveryCount,
    `before ${activeDeliveryCount} after ${deliveries.meta?.total ?? deliveries.data?.length}`,
  );

  const reactivate = await api(`/webhooks/${hook.data?.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'ACTIVE' },
  });
  check('webhook reactivated for inbound check', reactivate.status === 200 && reactivate.data?.status === 'ACTIVE');
  const rawInbound = JSON.stringify({ hello: 'phase-r', id: suffix });
  const inboundOk = await api('/webhooks/inbound/phase.r.inbound', {
    method: 'POST',
    token: adminToken,
    body: rawInbound,
    raw: true,
    headers: { 'x-webhook-signature': createHmac('sha256', hookSecret).update(rawInbound).digest('hex') },
  });
  check('signed inbound webhook accepted', inboundOk.status === 201 && inboundOk.data?.received === true, `status ${inboundOk.status}`);
  const inboundBad = await api('/webhooks/inbound/phase.r.inbound', {
    method: 'POST',
    token: adminToken,
    body: rawInbound,
    raw: true,
    headers: { 'x-webhook-signature': 'f'.repeat(64) },
  });
  check('invalid inbound signature rejected', inboundBad.status === 400, `status ${inboundBad.status}`);

  // Manual retry against a closed local port (first retry budget is plenty).
  const failingHook = await api('/webhooks', {
    method: 'POST',
    token: adminToken,
    body: {
      name: `Phase R failing ${suffix}`,
      url: 'http://127.0.0.1:9/fail',
      events: ['customer.created'],
    },
  });
  check('failing webhook created', failingHook.status === 201, `status ${failingHook.status}`);
  created.webhookIds.push(failingHook.data?.id);
  const customer4 = await api('/customers', {
    method: 'POST',
    token: adminToken,
    body: { type: 'COMPANY', firstName: 'Retry', lastName: suffix },
  });
  created.customerIds.push(customer4.data?.id);
  let failedDelivery = null;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    const list = await api(`/webhooks/deliveries?webhookId=${failingHook.data?.id}&limit=10`, { token: adminToken });
    failedDelivery = (list.data ?? []).find((d) => ['RETRYING', 'FAILED'].includes(d.status));
    if (failedDelivery) break;
  }
  check('failed webhook delivery recorded', Boolean(failedDelivery), failedDelivery?.status ?? 'none');
  if (failedDelivery) {
    check(
      'failed delivery has an error message',
      Boolean(failedDelivery.error),
      failedDelivery.error ? 'present' : 'missing',
    );
    const retry = await api(`/webhooks/deliveries/${failedDelivery.id}/retry`, {
      method: 'POST',
      token: adminToken,
    });
    check('manual webhook retry accepted', retry.status === 201 && retry.data?.retried === true, `status ${retry.status}`);
  }
  await new Promise((resolve) => receiver.close(resolve));

  // -------------------------------------------------------------- email/JSON ---
  console.log('\n--- EMAIL + REPORT EXPORTS ---');
  const email = await api('/email/send', {
    method: 'POST',
    token: adminToken,
    body: {
      to: `phase-r-${suffix}@example.invalid`,
      subject: `Phase R JSON transport ${suffix}`,
      text: 'Disposable local delivery check.',
    },
  });
  check('email queued', email.status === 201, `status ${email.status}`);
  let sentEmail = null;
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const list = await api('/email/messages?limit=20', { token: adminToken });
    sentEmail = (list.data ?? []).find((m) => m.id === email.data?.id);
    if (sentEmail?.status === 'SENT') break;
  }
  check('email delivered through JSON transport', sentEmail?.status === 'SENT', `status ${sentEmail?.status}`);
  check('email provider message id recorded', Boolean(sentEmail?.providerMessageId));

  const reportIds = [];
  for (const format of ['CSV', 'XLSX', 'PDF']) {
    const report = await api('/reports', {
      method: 'POST',
      token: adminToken,
      body: { name: `Phase R ${format} ${suffix}`, type: 'CUSTOMER_ACQUISITION', format },
    });
    check(`report ${format} queued`, report.status === 201, `status ${report.status}`);
    reportIds.push({ id: report.data?.id, format });
  }
  for (const report of reportIds) {
    let state = null;
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      state = await api(`/reports/${report.id}`, { token: adminToken });
      if (state.data?.status === 'COMPLETED' || state.data?.status === 'FAILED') break;
    }
    check(
      `report ${report.format} generated`,
      state?.data?.status === 'COMPLETED',
      `status ${state?.data?.status} error ${state?.data?.error ?? ''}`,
    );
    if (state?.data?.status === 'COMPLETED') {
      const download = await fetch(`${base}/reports/${report.id}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const buffer = Buffer.from(await download.arrayBuffer());
      const magicOk =
        report.format === 'CSV'
          ? buffer.length > 0
          : report.format === 'XLSX'
            ? buffer.subarray(0, 2).toString() === 'PK'
            : buffer.subarray(0, 4).toString() === '%PDF';
      check(`report ${report.format} downloads`, download.status === 200 && magicOk, `status ${download.status}`);
      check(
        `report ${report.format} attachment filename safe`,
        /^attachment; filename="[A-Za-z0-9_.-]+"$/.test(download.headers.get('content-disposition') ?? ''),
        download.headers.get('content-disposition') ?? 'missing',
      );
    }
  }

  // -------------------------------------------------------------- 2FA lockout ---
  console.log('\n--- 2FA LOCKOUT ---');
  tenantD = await registerTenant('phase-r-2fa');
  const enable = await api('/auth/2fa/enable', { method: 'POST', token: tenantD.accessToken });
  check('2FA secret issued', enable.status === 201 && Boolean(enable.data?.secret), `status ${enable.status}`);
  const secret = enable.data?.secret;
  const initialCode = authenticator.generate(secret);
  const verify = await api('/auth/2fa/verify', {
    method: 'POST',
    token: tenantD.accessToken,
    body: { code: initialCode },
  });
  check('2FA enabled with valid TOTP', verify.status === 201 && verify.data?.enabled === true, `status ${verify.status}`);
  const storedSecret = await prisma.user.findUnique({ where: { id: tenantD.userId }, select: { twoFactorSecret: true } });
  const reEnable = await api('/auth/2fa/enable', { method: 'POST', token: tenantD.accessToken });
  check('2FA enable cannot overwrite an enabled secret', reEnable.status === 400, `status ${reEnable.status}`);
  const storedAfter = await prisma.user.findUnique({ where: { id: tenantD.userId }, select: { twoFactorSecret: true } });
  check('stored 2FA secret unchanged', Boolean(storedSecret?.twoFactorSecret) && storedSecret?.twoFactorSecret === storedAfter?.twoFactorSecret);

  const wrongCode = initialCode === '000000' ? '111111' : '000000';
  let lastFailure = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    lastFailure = await api('/auth/login', {
      method: 'POST',
      body: { email: tenantD.email, password: tenantD.password, totpCode: wrongCode },
    });
    check(`wrong TOTP attempt ${attempt + 1} rejected`, lastFailure.status === 401, `status ${lastFailure.status}`);
  }
  const lockedUser = await prisma.user.findUnique({
    where: { id: tenantD.userId },
    select: { failedLoginAttempts: true, lockedUntil: true },
  });
  check(
    'second-factor failures trigger account lockout',
    lockedUser?.failedLoginAttempts >= 5 && lockedUser?.lockedUntil instanceof Date && lockedUser.lockedUntil > new Date(),
    `attempts ${lockedUser?.failedLoginAttempts} locked ${Boolean(lockedUser?.lockedUntil && lockedUser.lockedUntil > new Date())}`,
  );
  const lockedLogin = await api('/auth/login', {
    method: 'POST',
    body: { email: tenantD.email, password: tenantD.password, totpCode: authenticator.generate(secret) },
  });
  check('locked account rejects valid credentials', lockedLogin.status === 401, `status ${lockedLogin.status}`);

  // --------------------------------------------------------- socket expiry ---
  const disconnected = await existingDisconnect;
  check('suspended tenant existing socket is revalidated and closed', disconnected, `disconnected ${disconnected}`);
} finally {
  for (const socket of sockets) {
    try {
      socket.disconnect();
    } catch {
      /* already closed */
    }
  }
  if (tenantA) {
    try {
      await prisma.tenant.update({ where: { id: tenantA.tenantId }, data: { status: 'TRIAL' } });
    } catch {
      /* tenant removed */
    }
  }
  for (const id of created.webhookIds.filter(Boolean)) {
    await api(`/webhooks/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
  }
  for (const id of created.fieldIds.filter(Boolean)) {
    await api(`/custom-fields/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
  }
  for (const id of created.customerIds.filter(Boolean)) {
    await api(`/customers/${id}`, { method: 'DELETE', token: adminToken }).catch(() => undefined);
  }
  await prisma.$disconnect();
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase R security/integration smoke: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
