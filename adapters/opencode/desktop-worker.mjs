// Launch once per native approval. The model never selects a path or executable.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../desktop/worker.py', import.meta.url));
const desktop = ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'];
const outcomes = new Set(['blocked', 'cancelled', 'missing', 'stored', 'submitted', 'removed']);

export function runDesktop(op, account, { signal }, browser) {
  if (signal?.aborted || !['register', 'forget', 'login'].includes(op)) return 'blocked';
  const input = JSON.stringify({ op, account, browser: op === 'login' ? browser : null });
  return new Promise(resolve => {
    const child = spawn('/usr/bin/python3', ['-I', '-B', helper], {
      cwd: '/', detached: true, stdio: ['pipe', 'pipe', 'ignore'],
      env: Object.fromEntries(desktop.filter(k => process.env[k]).map(k => [k, process.env[k]])),
    });
    let output = '', stopped = false, kill;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch {}
        kill = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 3000);
      }
    };
    const timer = setTimeout(stop, op === 'register' ? 250000 : 150000);
    signal?.addEventListener('abort', stop, { once: true });
    child.on('error', stop);
    child.stdin.on('error', stop);
    child.stdout.on('data', chunk => {
      if (output.length + chunk.length > 32) stop();
      else output += chunk;
    });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(kill);
      signal?.removeEventListener('abort', stop);
      resolve(!stopped && code === 0 && outcomes.has(output) ? output : 'unconfirmed');
    });
    child.stdin.end(input);
  });
}
