import 'dotenv/config';
import { spawn } from 'child_process';
import { createHmac, randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const cwd = process.cwd();
const suffix = randomBytes(4).toString('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

async function api(path, { method = 'GET', token, body, headers = {}, baseUrl = base, raw = false } = {}) {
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
    return { status: response.status, data: payload?.data, error: payload?.error };
  }
  return { status: 429, data: null };
}

let token;
let webhookId;
let customerId;
let whatsappMessageId;
let strictApi;
try {
  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  token = login.data?.accessToken;
  check('admin login', login.status === 201 && Boolean(token), `status ${login.status}`);

  const secret = `phase-t-secret-${randomBytes(24).toString('hex')}`;
  const hook = await api('/webhooks', {
    method: 'POST',
    token,
    body: {
      name: `Phase T hook ${suffix}`,
      url: 'https://example.com/hook',
      events: ['phase.t.inbound'],
      secret,
    },
  });
  webhookId = hook.data?.id;
  check('webhook created with public URL', hook.status === 201, `status ${hook.status}`);
  const stored = webhookId ? await prisma.webhook.findUnique({ where: { id: webhookId } }) : null;
  check('webhook secret sealed at rest', Boolean(stored?.secret?.startsWith('enc:v1:')) && !stored.secret.includes(secret));
  const read = await api(`/webhooks/${webhookId}`, { token });
  check('webhook read does not expose the secret', !JSON.stringify(read.data ?? {}).includes(secret));

  const raw = JSON.stringify({ hello: 'phase-t', id: suffix });
  const timestamp = String(Date.now());
  const id = `evt-${suffix}`;
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.${id}.${raw}`)
    .digest('hex');
  const replayHeaders = {
    'x-webhook-signature': signature,
    'x-webhook-id': id,
    'x-webhook-timestamp': timestamp,
  };
  const first = await api('/webhooks/inbound/phase.t.inbound', {
    method: 'POST',
    token,
    body: raw,
    raw: true,
    headers: replayHeaders,
  });
  check('signed replay-protected inbound accepted', first.status === 201 && first.data?.received === true, `status ${first.status}`);
  const second = await api('/webhooks/inbound/phase.t.inbound', {
    method: 'POST',
    token,
    body: raw,
    raw: true,
    headers: replayHeaders,
  });
  check('replayed event id ignored', second.status === 201 && second.data?.duplicate === true, `status ${second.status}`);

  // A separate instance with the private-host override disabled must reject loopback URLs.
  strictApi = spawn(process.execPath, ['dist/src/main.js'], {
    cwd,
    env: { ...process.env, PORT: '3004', REDIS_DB: '4', WEBHOOK_ALLOW_PRIVATE_HOSTS: 'false' },
    stdio: 'ignore',
  });
  let strictReady = false;
  for (let i = 0; i < 60; i++) {
    try {
      const health = await fetch('http://127.0.0.1:3004/api/v1/health', { signal: AbortSignal.timeout(2000) });
      if (health.status === 200) {
        strictReady = true;
        break;
      }
    } catch {
      /* starting */
    }
    await sleep(500);
  }
  check('strict API instance started', strictReady, `ready ${strictReady}`);
  if (strictReady) {
    const ssrf = await api('/webhooks', {
      method: 'POST',
      token,
      body: { name: 'Internal', url: 'http://127.0.0.1:9/hook', events: ['lead.created'] },
      baseUrl: 'http://127.0.0.1:3004/api/v1',
    });
    check('internal webhook destination rejected', ssrf.status === 400, `status ${ssrf.status}`);
  }

  // Email must be linkable to a customer and appear in that customer's history.
  const customer = await api('/customers', {
    method: 'POST',
    token,
    body: { type: 'COMPANY', firstName: 'Phase', lastName: 'T', companyName: `Phase T Co ${suffix}` },
  });
  customerId = customer.data?.id;
  check('customer created for email link', customer.status === 201, `status ${customer.status}`);
  const email = await api('/email/send', {
    method: 'POST',
    token,
    body: {
      to: `phase-t-${suffix}@example.invalid`,
      subject: `Phase T follow-up ${suffix}`,
      text: 'Disposable history check.',
      customerId,
    },
  });
  check('email queued with customer link', email.status === 201, `status ${email.status}`);
  let history = null;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    history = await api(`/customers/${customerId}/history?limit=50`, { token });
    if (JSON.stringify(history.data ?? []).includes(`Phase T follow-up ${suffix}`)) break;
  }
  check('email appears in customer history', JSON.stringify(history?.data ?? []).includes(`Phase T follow-up ${suffix}`));

  // WhatsApp status reconciliation accepts a status-only body.
  const whatsapp = await api('/whatsapp/messages', {
    method: 'POST',
    token,
    body: { to: '+15550101000', content: { body: 'Phase T check' } },
  });
  whatsappMessageId = whatsapp.data?.id;
  check('whatsapp message queued', whatsapp.status === 201, `status ${whatsapp.status}`);
  if (whatsappMessageId) {
    const status = await api(`/whatsapp/messages/${whatsappMessageId}/status`, {
      method: 'PATCH',
      token,
      body: { status: 'delivered' },
    });
    check(
      'whatsapp status-only update accepted',
      status.status === 200 && status.data?.status === 'DELIVERED',
      `status ${status.status} value ${status.data?.status ?? 'none'}`,
    );
  }
} finally {
  if (strictApi) strictApi.kill('SIGKILL');
  if (webhookId) await api(`/webhooks/${webhookId}`, { method: 'DELETE', token }).catch(() => undefined);
  if (customerId) await api(`/customers/${customerId}`, { method: 'DELETE', token }).catch(() => undefined);
  await prisma.$disconnect();
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase T live security checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
