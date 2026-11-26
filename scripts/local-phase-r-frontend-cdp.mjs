import 'dotenv/config';
import { spawn } from 'child_process';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9223;
const profile = mkdtempSync(path.join(tmpdir(), 'crm-phase-r-cdp-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
  results.push({ name, ok: Boolean(ok) });
};

const browser = spawn(
  chrome,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  let endpoint = null;
  for (let i = 0; i < 60; i++) {
    try {
      endpoint = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      if (endpoint?.webSocketDebuggerUrl) break;
    } catch {
      /* browser still starting */
    }
    await sleep(200);
  }
  if (!endpoint) throw new Error('Chrome DevTools endpoint did not start.');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('No Chrome page target.');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  let sequence = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      consoleErrors.push({
        text: message.params.args?.map((arg) => arg.value ?? arg.description).join(' ').slice(0, 300),
        url: '',
      });
    }
    if (message.method === 'Log.entryAdded' && message.params?.entry?.level === 'error') {
      consoleErrors.push({
        text: message.params.entry.text.slice(0, 300),
        url: message.params.entry.url ?? '',
      });
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result?.value;
  };
  const waitFor = async (predicate, timeoutMs = 15000, label = 'condition') => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await predicate()) return true;
      await sleep(200);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  const metricsExpression = `(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
    };
    const nameOf = (el) => {
      const aria = el.getAttribute('aria-label'); if (aria && aria.trim()) return aria.trim();
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const text = labelledBy.split(/\\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ').trim();
        if (text) return text;
      }
      const title = el.getAttribute('title'); if (title && title.trim()) return title.trim();
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && l.innerText.trim()) return l.innerText.trim(); }
      const parentLabel = el.closest('label'); if (parentLabel && parentLabel.innerText.trim()) return parentLabel.innerText.trim();
      const placeholder = el.getAttribute('placeholder'); if (placeholder) return placeholder;
      return ((el.textContent || el.innerText || '') || el.value || '').trim();
    };
    const focusable = [...document.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')].filter((el) => {
      const ti = el.getAttribute('tabindex');
      if (ti !== null && Number(ti) < 0) return false;
      return visible(el);
    });
    const missingNames = focusable.filter((el) => !nameOf(el)).map((el) => ({
      html: el.outerHTML.slice(0, 320),
      row: (el.closest('tr')?.innerText || el.parentElement?.innerText || '').slice(0, 80)
    }));
    const inScrollContainer = (el) => {
      let parent = el.parentElement;
      while (parent && parent !== document.documentElement) {
        const overflowX = getComputedStyle(parent).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll') return true;
        parent = parent.parentElement;
      }
      return false;
    };
    const overflowing = [...document.querySelectorAll('body *')].filter((el) => {
      if (!visible(el)) return false;
      if (getComputedStyle(el).position === 'fixed') return false;
      if (inScrollContainer(el)) return false;
      const r = el.getBoundingClientRect();
      return r.right > innerWidth + 2 || r.left < -2;
    }).slice(0, 5).map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 60), right: Math.round(el.getBoundingClientRect().right) }));
    return {
      path: location.pathname,
      innerWidth,
      innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      mainTextLength: document.querySelector('main')?.innerText?.length || document.body.innerText.length,
      focusableCount: focusable.length,
      missingNamesCount: missingNames.length,
      missingNamesSample: missingNames.slice(0, 4),
      positiveTabIndex: focusable.filter((el) => Number(el.getAttribute('tabindex')) > 0).length,
      imagesNoAlt: [...document.querySelectorAll('img')].filter((el) => visible(el) && !el.hasAttribute('alt')).length,
      overflowSample: overflowing
    };
  })()`;

  const loginExpression = `(() => {
    const set = (el, value) => {
      const proto = el && el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set(document.querySelector('#email'), 'admin@demo.local');
    set(document.querySelector('#password'), 'Admin123!');
    document.querySelector('button[type=submit]').click();
    return true;
  })()`;

  const viewports = [
    { width: 375, height: 812, mobile: true },
    { width: 768, height: 1024, mobile: false },
    { width: 1440, height: 900, mobile: false },
  ];
  const pages = [
    { path: '/dashboard', heading: 'Dashboard' },
    { path: '/customers', heading: 'Customers' },
    { path: '/leads', heading: 'Leads' },
    { path: '/deals', heading: 'Deals' },
    { path: '/calendar', heading: 'Calendar' },
    { path: '/reports', heading: 'Reports' },
    { path: '/custom-fields', heading: 'Custom fields' },
    { path: '/webhooks', heading: 'Webhooks' },
  ];
  const screenshots = [];

  // One login per run: tokens are memory-only, so repeated navigations would
  // otherwise consume the auth endpoint's per-IP throttle.
  await send('Page.navigate', { url: 'http://localhost:5173/login' });
  await waitFor(async () => (await evaluate('document.readyState')) === 'complete', 15000, 'login load');
  await waitFor(async () => (await evaluate("!!(document.querySelector('#email') && document.querySelector('#password'))")) === true, 10000, 'login form');
  await evaluate(loginExpression);
  await waitFor(async () => (await evaluate('location.pathname')) === '/dashboard', 20000, 'dashboard');

  const goTo = async (pagePath, label) => {
    await evaluate(`(() => {
      if (location.pathname === '${pagePath}') return true;
      const link = document.querySelector('a[href="${pagePath}"]');
      if (link) link.click();
      else { history.pushState({}, '', '${pagePath}'); window.dispatchEvent(new PopStateEvent('popstate')); }
      return true;
    })()`);
    await waitFor(async () => (await evaluate('location.pathname')) === pagePath, 10000, `${label} ${pagePath}`);
  };

  for (const viewport of viewports) {
    const label = `${viewport.width}x${viewport.height}`;
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.mobile,
    });
    await send('Emulation.setTouchEmulationEnabled', {
      enabled: viewport.mobile,
      ...(viewport.mobile ? { maxTouchPoints: 1 } : {}),
    });

    for (const target of pages) {
      const pagePath = target.path;
      await goTo(pagePath, label);
      await waitFor(
        async () =>
          (
            await evaluate(
              `[...document.querySelectorAll('h1,h2')].some((el) => (el.textContent || '').trim() === ${JSON.stringify(target.heading)})`,
            )
          ) === true,
        12000,
        `${label} ${pagePath} heading`,
      );
      await waitFor(async () => (await evaluate(metricsExpression)).mainTextLength > 80, 12000, `${label} ${pagePath} content`);
      const metrics = await evaluate(metricsExpression);
      check(`${label} ${pagePath} no horizontal overflow`, metrics.scrollWidth <= metrics.innerWidth + 1, `scrollWidth ${metrics.scrollWidth} viewport ${metrics.innerWidth}`);
      check(
        `${label} ${pagePath} focusable elements named`,
        metrics.missingNamesCount === 0,
        `missing ${metrics.missingNamesCount} sample ${JSON.stringify(metrics.missingNamesSample.slice(0, 3))}`,
      );
      check(`${label} ${pagePath} no images without alt`, metrics.imagesNoAlt === 0, `count ${metrics.imagesNoAlt}`);
      check(`${label} ${pagePath} no positive tabindex`, metrics.positiveTabIndex === 0, `count ${metrics.positiveTabIndex}`);
      check(`${label} ${pagePath} no visible overflowing elements`, metrics.overflowSample.length === 0, JSON.stringify(metrics.overflowSample.slice(0, 2)));

      if (pagePath === '/customers') {
        const opened = await evaluate(`(() => {
          const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('New customer'));
          if (!btn) return false;
          btn.click();
          return true;
        })()`);
        check(`${label} customers new dialog opens`, opened, `button ${opened}`);
        if (opened) {
          await waitFor(async () => (await evaluate("!!document.querySelector('[role=dialog]')")) === true, 8000, `${label} dialog`);
          const dialog = await evaluate(`(() => {
            const el = document.querySelector('[role=dialog]');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), viewportWidth: innerWidth, viewportHeight: innerHeight };
          })()`);
          check(
            `${label} dialog fits viewport`,
            Boolean(dialog) && dialog.left >= -1 && dialog.right <= dialog.viewportWidth + 1 && dialog.top >= -1 && dialog.bottom <= dialog.viewportHeight + 1,
            JSON.stringify(dialog),
          );
          const closed = await evaluate(`(() => {
            const dialog = document.querySelector('[role=dialog]');
            const button = dialog && [...dialog.querySelectorAll('button')].find((b) => (b.textContent || '').includes('Close'));
            if (!button) return false;
            button.click();
            return true;
          })()`);
          check(`${label} dialog closes`, closed, `button ${closed}`);
          if (closed) {
            await waitFor(async () => (await evaluate("!!document.querySelector('[role=dialog]')")) === false, 8000, `${label} dialog closed`);
          }
        }
      }

      if (pagePath === '/dashboard') {
        const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const file = path.join(tmpdir(), `phase-r-${label}-dashboard.png`);
        writeFileSync(file, Buffer.from(shot.data, 'base64'));
        screenshots.push(file);
      }
    }
  }

  const uniqueErrors = [
    ...new Map(consoleErrors.map((error) => [`${error.text}|${error.url}`, error])).values(),
  ].filter((error) => !/favicon/i.test(`${error.text} ${error.url}`));
  check(
    'no browser console errors across responsive run',
    uniqueErrors.length === 0,
    uniqueErrors.slice(0, 3).map((error) => `${error.text} @ ${error.url || 'unknown'}`).join(' | '),
  );
  console.log(`Screenshots: ${screenshots.join(', ')}`);
} finally {
  if (ws) ws.close();
  browser.kill('SIGTERM');
}

const failed = results.filter((result) => !result.ok);
console.log(`\nPhase R responsive/accessibility checks: ${results.length - failed.length}/${results.length} passed. No secrets printed.`);
if (failed.length) process.exitCode = 1;
