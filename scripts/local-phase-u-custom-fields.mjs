import 'dotenv/config';
import { randomBytes } from 'crypto';

const base = process.env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const suffix = randomBytes(4).toString('hex');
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

let token;
const fields = [];
const records = [];
try {
  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  token = login.data?.accessToken;
  check('admin login', login.status === 201 && Boolean(token));

  const types = [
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
  const definitions = {};
  for (const [type, key, extra] of types) {
    const field = await api('/custom-fields', {
      method: 'POST',
      token,
      body: {
        entity: 'CUSTOMER',
        name: `pu_${key}_${suffix}`,
        label: `Phase U ${key}`,
        type,
        isRequired: key === 'text',
        ...extra,
      },
    });
    definitions[key] = field.data?.id;
    fields.push(field.data?.id);
    check(`definition ${type}`, field.status === 201, `status ${field.status}`);
  }

  const customer = await api('/customers', {
    method: 'POST',
    token,
    body: { type: 'COMPANY', firstName: 'Custom', lastName: suffix, companyName: `Custom Fields Co ${suffix}` },
  });
  records.push({ path: 'customers', id: customer.data?.id });
  check('customer created', customer.status === 201);

  const missingRequired = await api('/custom-fields/values', {
    method: 'POST',
    token,
    body: {
      entity: 'CUSTOMER',
      entityId: customer.data.id,
      values: [{ fieldId: definitions.number, value: 12 }],
    },
  });
  check('missing required field rejected', missingRequired.status === 400, `status ${missingRequired.status}`);

  const values = [
    [definitions.text, 'phase-u-value'],
    [definitions.textarea, 'long text'],
    [definitions.number, 42.5],
    [definitions.date, '2026-11-27'],
    [definitions.datetime, '2026-11-27T10:30:00Z'],
    [definitions.boolean, true],
    [definitions.select, 'A'],
    [definitions.multiselect, ['A', 'B']],
    [definitions.email, 'phase-u@example.invalid'],
    [definitions.phone, '+1 555 010 9999'],
    [definitions.url, 'https://example.com/phase-u'],
  ];
  const saved = await api('/custom-fields/values', {
    method: 'POST',
    token,
    body: { entity: 'CUSTOMER', entityId: customer.data.id, values: values.map(([fieldId, value]) => ({ fieldId, value })) },
  });
  check('all 11 values saved', saved.status === 201, `status ${saved.status}`);
  const read = await api(`/custom-fields/values/CUSTOMER/${customer.data.id}`, { token });
  const json = JSON.stringify(read.data ?? []);
  check(
    'values persisted and readable',
    read.status === 200 && ['phase-u-value', '42.5', 'phase-u@example.invalid', 'https://example.com/phase-u'].every((v) => json.includes(v)),
  );

  const disabled = await api(`/custom-fields/${definitions.textarea}`, {
    method: 'PATCH',
    token,
    body: { isActive: false },
  });
  check('definition disabled', disabled.status === 200);
  const rejectedInactive = await api('/custom-fields/values', {
    method: 'POST',
    token,
    body: { entity: 'CUSTOMER', entityId: customer.data.id, values: [{ fieldId: definitions.textarea, value: 'x' }] },
  });
  check('inactive field submission rejected', rejectedInactive.status === 400, `status ${rejectedInactive.status}`);

  for (const entity of ['LEAD', 'DEAL', 'CONTACT', 'TASK']) {
    const field = await api('/custom-fields', {
      method: 'POST',
      token,
      body: { entity, name: `pu_${entity.toLowerCase()}_${suffix}`, label: `Phase U ${entity}`, type: 'TEXT', isRequired: true },
    });
    fields.push(field.data?.id);
    check(`${entity} definition supported`, field.status === 201, `status ${field.status}`);
  }
} finally {
  for (const { path, id } of records) {
    if (id) await api(`/${path}/${id}`, { method: 'DELETE', token }).catch(() => undefined);
  }
  for (const id of fields.filter(Boolean)) {
    await api(`/custom-fields/${id}`, { method: 'DELETE', token }).catch(() => undefined);
  }
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase U custom-field checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
