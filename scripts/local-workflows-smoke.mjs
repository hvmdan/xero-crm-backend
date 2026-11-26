import 'dotenv/config';

const base = process.env.API_BASE ?? 'http://localhost:3000/api/v1';
const password = `Smoke_${Date.now()}Aa1!`;
const suffix = Date.now().toString().slice(-7);
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON */ }
  return { status: response.status, data: payload?.data, meta: payload?.meta };
}

const login = await api('/auth/login', { method: 'POST', body: { email: 'admin@demo.local', password: 'Admin123!' } });
const token = login.data.accessToken;

// Lead qualification, rescore and conversion (with deal).
const lead = await api('/leads', { method: 'POST', token, body: { firstName: 'Smoke', lastName: 'Lead', company: `Smoke Co ${suffix}`, email: `lead${suffix}@example.invalid` } });
check('lead create', lead.status === 201, `status ${lead.status}`);
const qualified = await api(`/leads/${lead.data.id}/qualify`, { method: 'POST', token });
check('lead qualify', qualified.status === 201 && qualified.data.status === 'QUALIFIED', `status ${qualified.status}`);
const rescored = await api(`/leads/${lead.data.id}/rescore`, { method: 'POST', token });
check('lead rescore', rescored.status === 201 && typeof rescored.data.score === 'number', `status ${rescored.status}`);
const converted = await api(`/leads/${lead.data.id}/convert`, { method: 'POST', token, body: { createDeal: true } });
check('lead conversion creates customer + deal', converted.status === 201 && !!converted.data.customerId && !!converted.data.dealId, `status ${converted.status}`);
const duplicate = await api(`/leads/${lead.data.id}/convert`, { method: 'POST', token, body: {} });
check('duplicate conversion rejected', duplicate.status === 400, `status ${duplicate.status}`);
const convertedCustomer = await api(`/customers/${converted.data.customerId}`, { token });
check('converted customer persisted', convertedCustomer.status === 200, `status ${convertedCustomer.status}`);

// Customer/contact association CRUD.
const customer = await api('/customers', { method: 'POST', token, body: { type: 'COMPANY', companyName: `Contact Co ${suffix}`, firstName: 'Contact', lastName: 'Owner' } });
check('customer create', customer.status === 201);
const contact = await api('/contacts', { method: 'POST', token, body: { customerId: customer.data.id, firstName: 'Primary', lastName: `Contact ${suffix}`, email: `c${suffix}@example.invalid`, isPrimary: true } });
check('contact create', contact.status === 201, `status ${contact.status}`);
const byCustomer = await api(`/customers/${customer.data.id}/contacts`, { token });
check('customer contacts association', byCustomer.status === 200 && byCustomer.data.some((c) => c.id === contact.data.id));
const contactUpdated = await api(`/contacts/${contact.data.id}`, { method: 'PATCH', token, body: { jobTitle: 'Smoke Manager' } });
check('contact update', contactUpdated.status === 200 && contactUpdated.data.jobTitle === 'Smoke Manager');
const contactDeleted = await api(`/contacts/${contact.data.id}`, { method: 'DELETE', token });
check('contact delete', contactDeleted.status === 200);

// Pipeline + stage CRUD, deal stage movement and win/loss.
const pipeline = await api('/pipelines', { method: 'POST', token, body: { name: `Smoke pipeline ${suffix}` } });
check('pipeline create', pipeline.status === 201);
const stages = pipeline.data.stages;
const stage = await api(`/pipelines/${pipeline.data.id}/stages`, { method: 'POST', token, body: { name: `Smoke stage ${suffix}`, probability: 40 } });
check('stage create', stage.status === 201);
const stageUpdated = await api(`/pipelines/${pipeline.data.id}/stages/${stage.data.id}`, { method: 'PATCH', token, body: { probability: 55 } });
check('stage update', stageUpdated.status === 200 && stageUpdated.data.probability === 55);
const ids = [...stages.map((s) => s.id), stage.data.id];
const reordered = await api(`/pipelines/${pipeline.data.id}/stages/reorder`, { method: 'POST', token, body: { stageIds: ids.slice().reverse() } });
check('stage reorder', reordered.status === 201, `status ${reordered.status}`);
const deal = await api('/deals', { method: 'POST', token, body: { name: `Smoke deal ${suffix}`, pipelineId: pipeline.data.id, stageId: stages[0].id, value: 500 } });
check('deal create', deal.status === 201, `status ${deal.status}`);
const moved = await api(`/deals/${deal.data.id}/move-stage`, { method: 'POST', token, body: { stageId: stages[1].id, note: 'smoke move' } });
check('deal stage move', moved.status === 201 && moved.data.stageId === stages[1].id, `status ${moved.status}`);
const history = await api(`/deals/${deal.data.id}/history`, { token });
check('deal history recorded', history.status === 200 && history.data.length >= 2, `entries ${history.data?.length}`);
const won = await api(`/deals/${deal.data.id}/win`, { method: 'POST', token, body: { note: 'smoke win' } });
check('deal win', won.status === 201 && won.data.status === 'WON', `status ${won.status}`);
const deal2 = await api('/deals', { method: 'POST', token, body: { name: `Smoke loss ${suffix}`, pipelineId: pipeline.data.id, value: 100 } });
const lost = await api(`/deals/${deal2.data.id}/lose`, { method: 'POST', token, body: {} });
check('deal lose', lost.status === 201 && lost.data.status === 'LOST', `status ${lost.status}`);
await api(`/deals/${deal.data.id}`, { method: 'DELETE', token });
await api(`/deals/${deal2.data.id}`, { method: 'DELETE', token });
const stageDeleted = await api(`/pipelines/${pipeline.data.id}/stages/${stage.data.id}`, { method: 'DELETE', token });
check('empty stage delete', stageDeleted.status === 200);
const pipelineDeleted = await api(`/pipelines/${pipeline.data.id}`, { method: 'DELETE', token });
check('pipeline delete', pipelineDeleted.status === 200);

// Team, department, user and role management.
const dept = await api('/departments', { method: 'POST', token, body: { name: `Smoke dept ${suffix}` } });
check('department create', dept.status === 201);
const childDept = await api('/departments', { method: 'POST', token, body: { name: `Smoke child ${suffix}`, parentId: dept.data.id } });
check('child department create', childDept.status === 201);
const tree = await api('/departments/tree', { token });
check('department tree', tree.status === 200 && tree.data.some((d) => d.parentId === dept.data.id));
const me = await api('/auth/profile', { token });
const team = await api('/teams', { method: 'POST', token, body: { name: `Smoke team ${suffix}`, memberIds: [me.data.id] } });
check('team create with member', team.status === 201 && team.data.members.length === 1);
const memberAdded = await api(`/teams/${team.data.id}/members`, { method: 'POST', token, body: { userId: me.data.id, role: 'LEAD' } });
check('team member role update', memberAdded.status === 201 && memberAdded.data.role === 'LEAD');
const memberRemoved = await api(`/teams/${team.data.id}/members/${me.data.id}`, { method: 'DELETE', token });
check('team member remove', memberRemoved.status === 200);
check('team delete', (await api(`/teams/${team.data.id}`, { method: 'DELETE', token })).status === 200);
check('child department delete', (await api(`/departments/${childDept.data.id}`, { method: 'DELETE', token })).status === 200);
check('department delete', (await api(`/departments/${dept.data.id}`, { method: 'DELETE', token })).status === 200);
const role = await api('/roles', { method: 'POST', token, body: { name: `SMOKE_${suffix}`, description: 'temporary' } });
check('role create', role.status === 201);
const user = await api('/users', { method: 'POST', token, body: { email: `smoke${suffix}@example.invalid`, password, firstName: 'Smoke', lastName: 'User', roleIds: [role.data.id] } });
check('user create', user.status === 201, `status ${user.status}`);
check('user status change', (await api(`/users/${user.data.id}/status`, { method: 'PATCH', token, body: { status: 'INACTIVE' } })).status === 200);
check('user delete', (await api(`/users/${user.data.id}`, { method: 'DELETE', token })).status === 200);
check('role delete', (await api(`/roles/${role.data.id}`, { method: 'DELETE', token })).status === 200);

// Task completion and calendar-backed date filters.
const task = await api('/tasks', { method: 'POST', token, body: { title: `Smoke task ${suffix}`, dueAt: new Date(Date.now() + 3600000).toISOString() } });
check('task create', task.status === 201);
const completed = await api(`/tasks/${task.data.id}/complete`, { method: 'POST', token });
check('task complete', completed.status === 201 && completed.data.status === 'COMPLETED', `status ${completed.status}`);
const due = await api('/tasks?dueBefore=' + encodeURIComponent(new Date(Date.now() + 86400000).toISOString()) + '&limit=5', { token });
check('calendar task range', due.status === 200 && due.meta.total > 0, `count ${due.meta?.total}`);
const acts = await api('/activities?from=' + encodeURIComponent(new Date(Date.now() - 86400000).toISOString()) + '&to=' + encodeURIComponent(new Date(Date.now() + 86400000).toISOString()) + '&limit=5', { token });
check('calendar activity range', acts.status === 200, `status ${acts.status}`);

const failed = results.filter((r) => !r.ok);
console.log(`Workflow smoke: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length) process.exitCode = 1;
