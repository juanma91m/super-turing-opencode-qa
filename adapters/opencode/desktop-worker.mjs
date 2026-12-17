// One private pipe per case. Never reuse a browser between sessions or aliases.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const helper = fileURLToPath(new URL('../desktop/worker.py', import.meta.url));
const desktop = ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'];
const outcomes = new Set(['blocked', 'cancelled', 'missing', 'stored', 'submitted', 'removed', 'done', 'closed']);

function launch() {
  const child = spawn('/usr/bin/python3', ['-I', '-B', helper], {
    cwd: '/', detached: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: Object.fromEntries(desktop.filter(k => process.env[k]).map(k => [k, process.env[k]])),
  });
  const lines = createInterface({ input: child.stdout, terminal: false })[Symbol.asyncIterator]();
  let stopped = false, kill;
  function stop() {
    if (stopped) return;
    stopped = true;
    child.stdin.end();
    if (!child.pid) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    kill = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 6000);
    kill.unref();
  }
  child.on('error', stop);
  child.stdin.on('error', stop);
  child.once('close', () => { stopped = true; clearTimeout(kill); });
  return {
    stop,
    async send(request, signal, timeout) {
      const input = JSON.stringify(request);
      if (stopped || signal?.aborted || Buffer.byteLength(input) > 16384) return 'blocked';
      const timer = setTimeout(stop, timeout);
      signal?.addEventListener('abort', stop, { once: true });
      try {
        child.stdin.write(input + '\n');
        const { done, value } = await lines.next();
        if (done || signal?.aborted || value.length > 2048) return 'unconfirmed';
        if (outcomes.has(value)) return value;
        if (request === 'snapshot' && value.startsWith('[')) return JSON.parse(value);
        return 'unconfirmed';
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      }
    },
  };
}

export function desktopCases() {
  let owner, worker, idle, busy = false;
  function close(sessionID) {
    if (sessionID !== undefined && sessionID !== owner?.sessionID) return;
    clearTimeout(idle);
    worker?.stop();
    worker = owner = undefined;
  }
  async function run(op, account, { signal, sessionID, mode = 'headless', steps, step }, browser) {
    if (busy || signal?.aborted || !['login','register','forget','step'].includes(op)) return 'blocked';
    if (op === 'step') {
      if (!owner || owner.sessionID !== sessionID || owner.account !== account ||
          (!['snapshot','close'].includes(step) && !owner.steps.some(s => s.name === step))) return 'blocked';
    } else if (worker || (steps && !sessionID)) return 'blocked';
    busy = true;
    clearTimeout(idle);
    let keep = false;
    try {
      if (op === 'step') {
        const result = await worker.send(step, signal, 15000);
        keep = result === 'done' || Array.isArray(result);
        return result;
      }
      worker = launch();
      const result = await worker.send({ op, account, browser: op === 'login' ? { ...browser, mode, steps } : null },
        signal, op === 'register' ? 250000 : 150000);
      if (op === 'login' && result === 'submitted' && steps?.length) {
        owner = { sessionID, account, steps };
        keep = true;
      }
      return result;
    } catch { return 'unconfirmed'; }
    finally {
      busy = false;
      if (keep) { idle = setTimeout(close, 600000); idle.unref(); }
      else close();
    }
  }
  return { run, close };
}

export function runDesktop(op, account, { signal }, browser) {
  return desktopCases().run(op, account, { signal }, browser);
}
