import 'dotenv/config';
import { createHmac, randomBytes } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import http from 'http';

const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const suffix = Date.now().toString().slice(-7);
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function api(p, { method = 'GET', token, body, form } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  for (let attempt = 0; attempt < 45; attempt++) {
    const r = await fetch(`${base}${p}`, { method, headers, ...(form ? { body: form } : body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 429) { await sleep(2000); continue; }
    let payload = null;
    try { payload = await r.json(); } catch { /* non-JSON */ }
    return { status: r.status, data: payload?.data, meta: payload?.meta };
  }
  return { status: 429, data: null, meta: null };
}
const login = await api('/auth/login', {
  method: 'POST',
  body: {
    email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
  },
});
const token = login.data.accessToken;

// File: valid PDF, download authorization, deletion and storage cleanup.
const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const form = new FormData();
form.append('file', new Blob([pdf], { type: 'application/pdf' }), `smoke-${suffix}.pdf`);
form.append('entityType', 'customer');
const uploaded = await api('/files/upload', { method: 'POST', token, form });
check('valid PDF upload', uploaded.status === 201, `status ${uploaded.status}`);
const fileId = uploaded.data?.id;
const ownerDownload = await fetch(`${base}/files/${fileId}/download`, { headers: { Authorization: `Bearer ${token}` } });
check('authenticated download', ownerDownload.status === 200, `status ${ownerDownload.status}`);
const anonDownload = await fetch(`${base}/files/${fileId}/download`);
check('unauthenticated download denied', anonDownload.status === 401, `status ${anonDownload.status}`);
const deleted = await api(`/files/${fileId}`, { method: 'DELETE', token });
check('file delete', deleted.status === 200);
const storageRoot = process.env.STORAGE_LOCAL_PATH ?? './storage/uploads';
const key = uploaded.data?.storageKey;
check('storage file removed', key ? !existsSync(path.resolve(storageRoot, key)) : false);

// Invalid signature and oversized uploads.
const badForm = new FormData();
badForm.append('file', new Blob([Buffer.from('not a real image')], { type: 'image/png' }), 'fake.png');
badForm.append('entityType', 'customer');
const bad = await api('/files/upload', { method: 'POST', token, form: badForm });
check('invalid MIME signature rejected', bad.status === 400, `status ${bad.status}`);
const bigForm = new FormData();
const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(11 * 1024 * 1024, 65)]);
bigForm.append('file', new Blob([big], { type: 'application/pdf' }), 'big.pdf');
bigForm.append('entityType', 'customer');
const tooBig = await api('/files/upload', { method: 'POST', token, form: bigForm });
check('oversized upload rejected', tooBig.status === 400 || tooBig.status === 413, `status ${tooBig.status}`);

// Webhook signing + delivery to a local mock receiver.
const secret = `smoke-secret-${randomBytes(24).toString('hex')}`;
const received = [];
const receiver = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    received.push({ body, signature: req.headers['x-crm-signature'], event: req.headers['x-crm-event'] });
    res.writeHead(200); res.end('ok');
  });
});
await new Promise((resolve) => receiver.listen(9876, '127.0.0.1', resolve));
const hook = await api('/webhooks', { method: 'POST', token, body: { name: `Smoke hook ${suffix}`, url: 'http://127.0.0.1:9876/hook', events: ['lead.created'], secret } });
check('webhook created with supplied secret', hook.status === 201, `status ${hook.status}`);
const hookRead = await api(`/webhooks/${hook.data.id}`, { token });
check('stored secret not returned on read', !JSON.stringify(hookRead.data ?? {}).includes(secret));
await api('/leads', { method: 'POST', token, body: { firstName: 'Hook', lastName: suffix } });
let signatureValid = false;
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  if (received.length) { signatureValid = createHmac('sha256', secret).update(received[0].body).digest('hex') === received[0].signature; break; }
}
check('webhook delivered locally', received.length > 0, `requests ${received.length}`);
check('webhook signature valid', signatureValid);
const deliveries = await api('/webhooks/deliveries?limit=10', { token });
check('delivery logged', deliveries.status === 200 && deliveries.meta.total > 0, `total ${deliveries.meta?.total}`);
await api(`/webhooks/${hook.data.id}`, { method: 'DELETE', token });
await new Promise((resolve) => receiver.close(resolve));

// Failure + retry path against a closed local port.
const failing = await api('/webhooks', { method: 'POST', token, body: { name: `Smoke fail ${suffix}`, url: 'http://127.0.0.1:9/fail', events: ['customer.created'] } });
check('failing webhook created', failing.status === 201);
await api('/customers', { method: 'POST', token, body: { type: 'COMPANY', firstName: 'Fail', lastName: suffix } });
let failedDelivery = null;
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const list = await api('/webhooks/deliveries?webhookId=' + failing.data.id + '&limit=5', { token });
  const candidate = list.data?.find((d) => d.status === 'FAILED' || (d.status === 'RETRYING' && Boolean(d.error)));
  if (candidate) { failedDelivery = candidate; break; }
}
check('failed delivery recorded', Boolean(failedDelivery), failedDelivery?.status ?? 'none');
if (failedDelivery) {
  check('delivery retry accepted', (await api(`/webhooks/deliveries/${failedDelivery.id}/retry`, { method: 'POST', token })).status === 201);
}
await api(`/webhooks/${failing.data.id}`, { method: 'DELETE', token });

const failed = results.filter((r) => !r.ok);
console.log(`Files/webhooks smoke: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
