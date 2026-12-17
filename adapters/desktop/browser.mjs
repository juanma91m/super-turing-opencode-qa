// Isolated trusted test application only. No endpoint for arbitrary browser actions.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import path from 'node:path';

// Check the live form again in the same evaluation that fills and submits it.
function form({ login, marker, record }) {
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const one = selector => {
    const list = [...document.querySelectorAll(selector)].filter(visible);
    return list.length === 1 ? list[0] : null;
  };
  const user = one('input[autocomplete="username"]');
  const pass = one('input[type="password"]');
  const button = one('button[type="submit"],button:not([type]),input[type="submit"]');
  const target = pass?.form;
  const safe = () => location.href === login && window === window.top && !window.frames.length &&
    !document.querySelector('input[autocomplete="one-time-code"],input[autocomplete="new-password"],base[target]') &&
    ![...document.querySelectorAll('[data-testid]')].some(el => el.dataset.testid === marker && visible(el)) &&
    target && user && button && target === user.form && target === button.form &&
    [user, pass, button].every(el => el.isConnected && visible(el) && !el.matches(':disabled') && !el.readOnly) &&
    ['text', 'email', 'tel'].includes(user.type) && pass.type === 'password' &&
    !target.target && new URL(target.action).origin === location.origin &&
    !['formaction', 'formmethod', 'formtarget', 'formenctype'].some(k => button.hasAttribute(k));
  if (!safe() || user.value || pass.value) return false;
  if (!record) return true;
  // A JS application may intercept submit; never fall back to a native GET.
  target.addEventListener('submit', event => {
    if (!safe() || target.method !== 'post') event.preventDefault();
  }, true);
  for (const [field, value] of [[user, record[0]], [pass, record[1]]]) {
    if (!safe()) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (!safe()) return false;
  button.click();
  return true;
}

async function start({ origin, settings }) {
  const { runtime, loginPath, successTestId: marker, steps, mode = 'headless' } = settings;
  assert(['headless', 'visible'].includes(mode));
  assert(path.isAbsolute(runtime) && /^\/[a-zA-Z0-9_/-]*$/.test(loginPath) && !loginPath.includes('//'));
  assert(/^[a-zA-Z0-9_-]{1,80}$/.test(marker));
  const login = origin + loginPath;
  const { chromium } = createRequire(import.meta.url)(path.join(runtime, 'node_modules/playwright-core'));
  const browser = await chromium.launch({
    executablePath: path.join(runtime, 'browser/chrome'), chromiumSandbox: true, headless: mode !== 'visible',
    args: mode === 'visible' && !process.env.DISPLAY && process.env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : [],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    let blocked = false;
    await context.routeWebSocket(/.*/, ws => ws.close());
    await context.route('**/*', async route => {
      try {
        const url = new URL(route.request().url());
        if (!blocked && url.origin === origin && !url.username && !url.password) {
          // A normal continue() can silently follow a cross-origin 307 with the POST body.
          const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 10000 });
          const status = response.status();
          if (status < 300 || status >= 400 || status === 304) return await route.fulfill({ response });
        }
      } catch {}
      blocked = true;
      await route.abort().catch(() => {});
    });
    const page = await context.newPage();
    context.on('page', popup => { blocked = true; popup.close().catch(() => {}); });
    await page.goto(login, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.locator('input[type=password]').first().waitFor({ state: 'visible', timeout: 5000 });
    const check = async record => !blocked && page.frames().length === 1 &&
      await page.evaluate(form, { login, marker, record }) && !blocked;
    for (let i = 0; i < 2; i++) {
      if (await receive() !== 'check' || !await check()) return;
      process.stdout.write('ready\n');
    }
    const record = await receive();
    if (!Array.isArray(record) || record.length !== 2 || !await check(record)) return;
    await page.getByTestId(marker).waitFor({ state: 'visible', timeout: 8000 });
    record.fill(null);
    const safe = async () => !blocked && new URL(page.url()).origin === origin && page.frames().length === 1 &&
      !await page.locator('input[type=password]:visible,input[autocomplete=one-time-code]:visible').count();
    if (!await safe()) return;
    process.stdout.write('submitted\n');
    if (!steps?.length) return;
    page.setDefaultTimeout(8000);
    while (await safe()) {
      const name = await receive();
      if (!await safe() || name === 'close') return;
      if (name === 'snapshot') {
        const visible = [];
        for (const step of steps) if (await page.getByTestId(step.target).isVisible()) visible.push(step.name);
        if (!await safe()) return;
        process.stdout.write(JSON.stringify(visible) + '\n');
        continue;
      }
      const step = steps.find(s => s.name === name);
      if (!step) return;
      const locator = page.getByTestId(step.target);
      if (step.action === 'wait') await locator.waitFor({ state: 'visible' });
      else {
        if (!await locator.isVisible() || !await safe()) return;
        if (step.action === 'click') await locator.click();
        else if (step.action === 'select') await locator.selectOption({ value: step.value });
        else if (step.action === 'press') await locator.press(step.value);
        else if (step.action === 'fill') {
          await locator.and(page.locator('input[type=text],input:not([type]),textarea')).fill(step.value);
        } else return;
      }
      if (!await safe()) return;
      process.stdout.write('done\n');
    }
  } finally { await browser.close(); }
}

const lines = createInterface({ input: process.stdin, terminal: false });
const stream = lines[Symbol.asyncIterator]();
async function receive() {
  const { done, value } = await stream.next();
  if (done) throw new Error('Closed');
  return JSON.parse(value);
}
try { await start(await receive()); }
catch { process.exitCode = 1; }
finally { lines.close(); process.stdin.destroy(); }
