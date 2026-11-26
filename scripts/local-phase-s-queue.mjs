import 'dotenv/config';
import { spawn } from 'child_process';
import { randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const base = process.env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const cwd = process.cwd();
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
    return { status: response.status, data: payload?.data };
  }
  return { status: 429, data: null };
}

async function waitForHttp(port, expected, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  let last = 0;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`, { signal: AbortSignal.timeout(2000) });
      last = response.status;
      if (last === expected) return last;
    } catch {
      /* not listening yet */
    }
    await sleep(500);
  }
  return last;
}

function startApi(port, extraEnv = {}) {
  const child = spawn(process.execPath, ['dist/src/main.js'], {
    cwd,
    env: { ...process.env, PORT: String(port), ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (chunk) => {
    logs = (logs + chunk.toString()).slice(-4000);
  });
  child.stderr.on('data', (chunk) => {
    logs = (logs + chunk.toString()).slice(-4000);
  });
  return { child, getLogs: () => logs };
}

async function stopApi(instance) {
  const exited = new Promise((resolve) => instance.child.once('exit', (code, signal) => resolve({ code, signal })));
  instance.child.kill('SIGTERM');
  const result = await Promise.race([
    exited,
    sleep(15000).then(() => ({ code: null, signal: 'timeout' })),
  ]);
  if (result.signal === 'timeout') instance.child.kill('SIGKILL');
  return result;
}

let taskId;
let token;
try {
  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
    },
  });
  token = login.data?.accessToken;
  check('admin login for queue checks', login.status === 201 && Boolean(token), `status ${login.status}`);

  const profile = await api('/auth/profile', { token });
  const task = await api('/tasks', {
    method: 'POST',
    token,
    body: {
      title: `Phase S reminder ${randomBytes(4).toString('hex')}`,
      status: 'PENDING',
      assigneeId: profile.data?.id,
      dueAt: new Date(Date.now() + 60_000).toISOString(),
      reminders: [{ remindAt: new Date(Date.now() + 3000).toISOString(), channel: 'IN_APP' }],
    },
  });
  check('task with reminder created', task.status === 201, `status ${task.status}`);
  taskId = task.data?.id;

  let reminder = null;
  if (taskId) {
    for (let i = 0; i < 25; i++) {
      reminder = await prisma.reminder.findFirst({ where: { taskId } });
      if (reminder?.status === 'SENT') break;
      await sleep(1000);
    }
  }
  check('scheduled reminder processed by worker', reminder?.status === 'SENT', `status ${reminder?.status ?? 'none'}`);
  const notification = reminder
    ? await prisma.notification.findFirst({
        where: { tenantId: profile.data?.tenantId, userId: profile.data?.id, type: 'task.reminder' },
        orderBy: { createdAt: 'desc' },
      })
    : null;
  check('reminder produced an in-app notification', Boolean(notification), notification ? 'present' : 'missing');

  // Windows child.kill('SIGTERM') terminates without delivering the signal to
  // Node listeners, so that live assertion is not meaningful here. The handler
  // is covered by shutdown.spec.ts and phase-s-config-check.mjs instead.
  if (process.platform !== 'win32') {
    const graceful = startApi(3002, { REDIS_DB: '2' });
    const gracefulStatus = await waitForHttp(3002, 200);
    check('disposable API instance started', gracefulStatus === 200, `status ${gracefulStatus}`);
    const gracefulExit = await stopApi(graceful);
    check('graceful SIGTERM exits cleanly', gracefulExit.code === 0, JSON.stringify(gracefulExit));
  } else {
    console.log('SKIP live SIGTERM assertion on Windows (covered by unit and static checks)');
  }

  // A second instance with an unreachable Redis verifies health fails closed (503).
  const degraded = startApi(3003, { REDIS_DB: '3', REDIS_PORT: '6399', REDIS_HOST: '127.0.0.1' });
  const degradedStatus = await waitForHttp(3003, 503);
  check('degraded health returns HTTP 503', degradedStatus === 503, `status ${degradedStatus}`);
  if (process.platform !== 'win32') {
    const degradedExit = await stopApi(degraded);
    check('degraded instance also shuts down cleanly', degradedExit.code === 0, JSON.stringify(degradedExit));
  } else {
    await stopApi(degraded);
  }
} finally {
  if (taskId && token) await api(`/tasks/${taskId}`, { method: 'DELETE', token }).catch(() => undefined);
  await prisma.$disconnect();
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase S queue/reliability checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
