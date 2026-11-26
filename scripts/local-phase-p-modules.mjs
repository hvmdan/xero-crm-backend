import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const suffix = randomBytes(5).toString('hex');
const results = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

async function api(path, { method = 'GET', token, body, retry429 = false } = {}) {
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (retry429 && response.status === 429) { await sleep(2000); continue; }
    let payload = null;
    try { payload = await response.json(); } catch { /* non-JSON */ }
    return { status: response.status, data: payload?.data, meta: payload?.meta };
  }
  return { status: 429, data: null, meta: null };
}

async function register(slug) {
  const email = `${slug}@example.invalid`;
  const password = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
  const r = await api('/auth/register', {
    method: 'POST', retry429: true,
    body: { tenantName: `Phase P ${slug}`, tenantSlug: slug, email, password, firstName: 'Phase', lastName: 'P' },
  });
  check(`register ${slug}`, r.status === 201, `status ${r.status}`);
  const raw = randomBytes(32).toString('hex');
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) throw new Error(`No tenant created for ${slug}`);
  const user = await prisma.user.findFirst({ where: { tenantId: tenant.id, email } });
  await prisma.emailVerificationToken.create({
    data: {
      tenantId: tenant.id, userId: user.id,
      tokenHash: createHash('sha256').update(raw).digest('hex'),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  await api('/auth/verify-email', { method: 'POST', body: { token: raw } });
  return { token: r.data.accessToken, tenantId: tenant.id, userId: user.id, password, email };
}

const adminLogin = await api('/auth/login', {
  method: 'POST',
  body: {
    email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
  },
});
const admin = adminLogin.data.accessToken;
const adminProfile = await api('/auth/profile', { token: admin });
const adminUserId = adminProfile.data.id;
const tenantA = await register(`phase-p-a-${suffix}`);
const tenantB = await register(`phase-p-b-${suffix}`);
await sleep(500);

// Restricted user (customers:read only) for permission enforcement.
const readPerm = await prisma.permission.findUnique({ where: { name: 'customers:read' } });
const role = await api('/roles', { method: 'POST', token: admin, body: { name: `PHASE_P_${suffix}`, permissionIds: [readPerm.id] } });
const limitedEmail = `limited${suffix}@example.invalid`;
const limitedPassword = `Smoke_${randomBytes(12).toString('hex')}Aa1!`;
const limitedUser = await api('/users', {
  method: 'POST', token: admin,
  body: { email: limitedEmail, password: limitedPassword, firstName: 'Limited', lastName: 'User', roleIds: [role.data.id] },
});
const rawLimited = randomBytes(32).toString('hex');
await prisma.emailVerificationToken.create({
  data: {
    tenantId: tenantA.tenantId, userId: limitedUser.data.id,
    tokenHash: createHash('sha256').update(rawLimited).digest('hex'),
    expiresAt: new Date(Date.now() + 3600000),
  },
});
await api('/auth/verify-email', { method: 'POST', body: { token: rawLimited } });
const limitedLogin = await api('/auth/login', { method: 'POST', body: { email: limitedEmail, password: limitedPassword } });
const limited = limitedLogin.data.accessToken;

console.log('\n--- WORKFLOWS ---');
const manualCustomer = await api('/customers', {
  method: 'POST', token: admin,
  body: { type: 'COMPANY', firstName: 'Workflow', lastName: suffix, companyName: `Workflow Co ${suffix}` },
});
const wfList = await api('/workflows?limit=5', { token: admin });
check('workflow list', wfList.status === 200, `status ${wfList.status}`);
const wfFilter = await api('/workflows?status=DRAFT&limit=10', { token: admin });
check('workflow status filter', wfFilter.status === 200 && (wfFilter.data ?? []).every((w) => w.status === 'DRAFT'));
const wf = await api('/workflows', {
  method: 'POST', token: admin,
  body: { name: `Phase P workflow ${suffix}`, trigger: 'MANUAL', status: 'DRAFT', actions: [{ type: 'CREATE_TASK', config: { title: `Phase P task ${suffix}` } }] },
});
check('workflow create', wf.status === 201, `status ${wf.status}`);
const wfEdit = await api(`/workflows/${wf.data.id}`, { method: 'PATCH', token: admin, body: { name: `Renamed ${suffix}`, description: 'Phase P edit' } });
check('workflow edit', wfEdit.status === 200 && wfEdit.data.name === `Renamed ${suffix}`);
const activate = await api(`/workflows/${wf.data.id}`, { method: 'PATCH', token: admin, body: { status: 'ACTIVE' } });
check('workflow activate', activate.status === 200 && activate.data.status === 'ACTIVE');
const deactivate = await api(`/workflows/${wf.data.id}`, { method: 'PATCH', token: admin, body: { status: 'INACTIVE' } });
check('workflow deactivate', deactivate.status === 200 && deactivate.data.status === 'INACTIVE');
check('workflow tenant isolation', (await api(`/workflows/${wf.data.id}`, { token: tenantB.token })).status === 404);
const manual = await api(`/workflows/${wf.data.id}/trigger`, { method: 'POST', token: admin, body: { entityType: 'Customer', entityId: manualCustomer.data.id } });
check('workflow manual trigger', manual.status === 201 && Boolean(manual.data.id), `status ${manual.status}`);
let manualState = null;
for (let i = 0; i < 10; i++) {
  await sleep(700);
  manualState = await api(`/workflows/executions/${manual.data.id}`, { token: admin });
  if (manualState.data?.status !== 'RUNNING') break;
}
check('manual execution succeeds', manualState?.data?.status === 'SUCCESS', `status ${manualState?.data?.status} error ${manualState?.data?.error}`);
const history = await api(`/workflows/executions?workflowId=${wf.data.id}&limit=10`, { token: admin });
check('workflow execution history', history.status === 200 && (history.data ?? []).some((e) => e.id === manual.data.id));
const badRetry = await api(`/workflows/executions/${manual.data.id}/retry`, { method: 'POST', token: admin });
check('retry rejects non-failed execution', badRetry.status === 400, `status ${badRetry.status}`);

const failingWf = await api('/workflows', {
  method: 'POST', token: admin,
  body: { name: `Phase P failing ${suffix}`, trigger: 'MANUAL', status: 'ACTIVE', actions: [{ type: 'ASSIGN_LEAD', config: {} }] },
});
const failedExec = await api(`/workflows/${failingWf.data.id}/trigger`, {
  method: 'POST', token: admin, body: { entityType: 'Customer', entityId: 'phase-p-fail' },
});
let failedState = null;
for (let i = 0; i < 15; i++) {
  await sleep(1000);
  failedState = await api(`/workflows/executions/${failedExec.data.id}`, { token: admin });
  if (failedState.data?.status === 'FAILED') break;
}
check('failed workflow execution recorded', failedState?.data?.status === 'FAILED', `status ${failedState?.data?.status} error ${failedState?.data?.error}`);
if (failedState?.data?.status === 'FAILED') {
  const retried = await api(`/workflows/executions/${failedExec.data.id}/retry`, { method: 'POST', token: admin });
  check('retry failed execution', retried.status === 201 && retried.data.retried === true, `status ${retried.status}`);
  const afterRetry = await api(`/workflows/executions/${failedExec.data.id}`, { token: admin });
  check('retried execution requeued', ['RUNNING', 'FAILED', 'SUCCESS'].includes(afterRetry.data?.status), `status ${afterRetry.data?.status}`);
}
check('workflow delete', (await api(`/workflows/${wf.data.id}`, { method: 'DELETE', token: admin })).status === 200);
check('failing workflow delete', (await api(`/workflows/${failingWf.data.id}`, { method: 'DELETE', token: admin })).status === 200);

console.log('\n--- AUDIT LOGS ---');
const page1 = await api('/audit-logs?page=1&limit=2', { token: admin });
check('audit pagination page 1', page1.status === 200 && page1.data.length === 2 && page1.meta.hasNext === true, `total ${page1.meta?.total}`);
const page2 = await api('/audit-logs?page=2&limit=2', { token: admin });
check('audit pagination page 2 differs', page2.status === 200 && page2.data[0]?.id !== page1.data[0]?.id);
const byAction = await api('/audit-logs?action=CREATE&limit=10', { token: admin });
check('audit action filter', byAction.status === 200 && byAction.data.length > 0 && byAction.data.every((e) => e.action === 'CREATE'), `count ${byAction.data?.length}`);
const byEntity = await api('/audit-logs?entityType=Customer&limit=10', { token: admin });
check('audit resource filter', byEntity.status === 200 && byEntity.data.length > 0 && byEntity.data.every((e) => e.entityType === 'Customer'), `count ${byEntity.data?.length}`);
const byActor = await api(`/audit-logs?actorId=${adminUserId}&limit=10`, { token: admin });
check('audit actor filter', byActor.status === 200 && byActor.data.length > 0 && byActor.data.every((e) => e.actorId === adminUserId), `count ${byActor.data?.length}`);
check('audit expandable details present', byActor.data.some((e) => e.changes !== undefined));
check('audit permission enforcement', (await api('/audit-logs', { token: limited })).status === 403);
const bAudit = await api('/audit-logs?limit=100', { token: tenantB.token });
check('audit tenant isolation', bAudit.status === 200 && !(bAudit.data ?? []).some((e) => e.actorId === adminUserId), `count ${bAudit.data?.length}`);

console.log('\n--- CUSTOM FIELDS ---');
const field = await api('/custom-fields', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', name: `phase_p_${suffix}`, label: `Phase P ${suffix}`, type: 'TEXT' } });
check('custom field create', field.status === 201, `status ${field.status}`);
const fieldEdit = await api(`/custom-fields/${field.data.id}`, { method: 'PATCH', token: admin, body: { label: `Edited ${suffix}` } });
check('custom field edit', fieldEdit.status === 200 && fieldEdit.data.label === `Edited ${suffix}`);
check('custom field type validation', (await api('/custom-fields', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', name: 'bad_type', label: 'Bad', type: 'NOT_A_TYPE' } })).status === 400);
check('custom field JSON options validation', (await api('/custom-fields', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', name: 'bad_opts', label: 'Bad', type: 'SELECT', options: 'not-an-array' } })).status === 400);
const selectField = await api('/custom-fields', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', name: `phase_p_sel_${suffix}`, label: 'Select', type: 'SELECT', options: ['A', 'B'] } });
check('custom field valid JSON options', selectField.status === 201);
const cfCustomer = await api('/customers', { method: 'POST', token: admin, body: { type: 'COMPANY', firstName: 'Phase', lastName: suffix, companyName: `Phase P Co ${suffix}` } });
check('customer for field values', cfCustomer.status === 201);
const valuesBefore = await api(`/custom-fields/values/CUSTOMER/${cfCustomer.data.id}`, { token: admin });
check('custom field values read', valuesBefore.status === 200, `status ${valuesBefore.status}`);
const setValue = await api('/custom-fields/values', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', entityId: cfCustomer.data.id, values: [{ fieldId: field.data.id, value: 'phase-p-value' }] } });
check('custom field value update', setValue.status === 201, `status ${setValue.status}`);
const valuesAfter = await api(`/custom-fields/values/CUSTOMER/${cfCustomer.data.id}`, { token: admin });
check('custom field value persisted', valuesAfter.status === 200 && JSON.stringify(valuesAfter.data).includes('phase-p-value'));
check('custom field foreign field rejected', (await api('/custom-fields/values', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', entityId: cfCustomer.data.id, values: [{ fieldId: randomBytes(12).toString('hex'), value: 'x' }] } })).status === 400);
const requiredField = await api('/custom-fields', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', name: `phase_p_req_${suffix}`, label: 'Required', type: 'TEXT', isRequired: true } });
check('required custom field created', requiredField.status === 201);
const missingRequired = await api('/custom-fields/values', { method: 'POST', token: admin, body: { entity: 'CUSTOMER', entityId: cfCustomer.data.id, values: [{ fieldId: field.data.id, value: 'only-one' }] } });
check('missing required value rejected', missingRequired.status === 400, `status ${missingRequired.status}`);
check('custom field tenant isolation', (await api(`/custom-fields/${field.data.id}`, { token: tenantB.token })).status === 404);
check('custom field delete', (await api(`/custom-fields/${field.data.id}`, { method: 'DELETE', token: admin })).status === 200);
check('select field delete', (await api(`/custom-fields/${selectField.data.id}`, { method: 'DELETE', token: admin })).status === 200);
check('required field delete', (await api(`/custom-fields/${requiredField.data.id}`, { method: 'DELETE', token: admin })).status === 200);

console.log('\n--- TAGS ---');
const tag = await api('/tags', { method: 'POST', token: admin, body: { name: `phase-p-${suffix}`, color: '#123456' } });
check('tag create with color', tag.status === 201 && tag.data.color === '#123456', `status ${tag.status}`);
const tagEdit = await api(`/tags/${tag.data.id}`, { method: 'PATCH', token: admin, body: { name: `phase-p-edited-${suffix}`, color: '#abcdef' } });
check('tag edit + color change', tagEdit.status === 200 && tagEdit.data.color === '#abcdef');
const tagSearch = await api(`/tags?search=${suffix}&limit=20`, { token: admin });
check('tag search', tagSearch.status === 200 && (tagSearch.data ?? []).some((t) => t.id === tag.data.id));
const tagNoMatch = await api('/tags?search=zzzz-no-match&limit=20', { token: admin });
check('tag search empty state', tagNoMatch.status === 200 && (tagNoMatch.data ?? []).length === 0);
check('tag tenant isolation', (await api(`/tags/${tag.data.id}`, { token: tenantB.token })).status === 404);
const assigned = await api(`/customers/${cfCustomer.data.id}/tags`, { method: 'PATCH', token: admin, body: { tagIds: [tag.data.id] } });
check('tag assignment to customer', assigned.status === 200 && JSON.stringify(assigned.data).includes(tag.data.id), `status ${assigned.status}`);
const customerWithTag = await api(`/customers/${cfCustomer.data.id}`, { token: admin });
check('tag visible on customer', JSON.stringify(customerWithTag.data).includes(tag.data.id));
const removed = await api(`/customers/${cfCustomer.data.id}/tags`, { method: 'PATCH', token: admin, body: { tagIds: [] } });
check('tag removal from customer', removed.status === 200 && !JSON.stringify(removed.data).includes(tag.data.id));
check('tag delete', (await api(`/tags/${tag.data.id}`, { method: 'DELETE', token: admin })).status === 200);

// Cleanup disposable RBAC artifacts.
await api(`/users/${limitedUser.data.id}`, { method: 'DELETE', token: admin });
await api(`/roles/${role.data.id}`, { method: 'DELETE', token: admin });
await api(`/customers/${cfCustomer.data.id}`, { method: 'DELETE', token: admin });
await api(`/customers/${manualCustomer.data.id}`, { method: 'DELETE', token: admin });

const failed = results.filter((r) => !r.ok);
await prisma.$disconnect();
console.log(`\nPhase P module matrix: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
