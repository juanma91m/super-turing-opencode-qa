"""Single-use child of the trusted approval gate. No network or listener."""
import json
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from qa_credentials import Account, operate


class Browser:
    def __init__(self, process, origin, settings):
        self.process = process
        self.origin = origin
        self.send({'origin': origin, 'settings': settings})

    def send(self, value):
        self.process.stdin.write(json.dumps(value) + '\n')
        self.process.stdin.flush()

    def ready_origin(self):
        self.send('check')
        if self.process.stdout.readline(32) == 'ready\n':
            return self.origin
        return None

    def submit_once(self, origin, user, password):
        if origin != self.origin:
            return False
        # Only the private browser child sees this pipe, never OpenCode.
        self.send([user, password])
        return self.process.stdout.readline(32) == 'submitted\n'


def desktop_consent(op, account, mode):
    # A standalone pipe is not proof of an OpenCode approval. Never let a
    # caller with stdin alone use this helper to read or delete a saved account.
    if op == 'register':
        return True  # Both values must be entered in scoped desktop dialogs.
    if not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
        return False
    action = {'login': f'Iniciar sesión QA ({mode})', 'forget': 'Eliminar'}[op]
    message = f'{action}: {account.project}/{account.environment} · {account.alias} · {account.origin}'
    result = subprocess.run(['/usr/bin/zenity', '--question', '--default-cancel', '--no-markup',
                             '--title', 'QA', '--text', message],
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            env={**os.environ, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'}, timeout=60)
    return result.returncode == 0


def interact(browser, steps):
    names = {step['name'] for step in steps}
    print('submitted', flush=True)
    while select.select([sys.stdin], [], [], 600)[0]:
        line = sys.stdin.readline(128)
        if not line:
            break
        step = json.loads(line)
        if step == 'close':
            return 'closed'
        if step != 'snapshot' and step not in names:
            break
        browser.send(step)
        reply = browser.process.stdout.readline(2048)
        if step == 'snapshot':
            visible = json.loads(reply)
            if not isinstance(visible, list) or len(visible) > len(names) or not all(s in names for s in visible):
                break
            print(json.dumps(visible), flush=True)
        elif reply == 'done\n':
            print('done', flush=True)
        else:
            break
    return 'unconfirmed'


def run(request):
    op = request['op']
    account = Account(**request['account'])
    settings = request.get('browser') or {}
    mode = settings.get('mode', 'headless')
    if mode not in ('headless', 'visible') or (mode == 'visible' and not settings.get('steps')):
        return 'blocked'
    if not desktop_consent(op, account, mode):
        return 'cancelled'
    pending = [(op, account)]

    def consume(action, reference):
        return bool(pending) and pending.pop() == (action, reference)

    if op != 'login':
        return operate(account, op, confirm=consume)
    with tempfile.TemporaryDirectory(dir='/dev/shm', prefix='qa-') as home:
        env = {'HOME': home, 'TMPDIR': home, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'}
        if mode == 'visible':
            if not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
                return 'blocked'
            env.update({k: os.environ[k] for k in ('DISPLAY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR','XAUTHORITY')
                        if os.environ.get(k)})
        with subprocess.Popen(['/usr/bin/node', str(HERE / 'browser.mjs')],
                              env=env, cwd=home, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, text=True) as process:
            try:
                browser = Browser(process, account.origin, request['browser'])
                result = operate(account, op, confirm=consume, browser=browser)
                if result == 'submitted' and settings.get('steps'):
                    return interact(browser, settings['steps'])
                return result
            finally:
                process.stdin.close()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()


def main():
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        result = run(json.loads(sys.stdin.readline(16385)))
    except Exception:
        result = 'unconfirmed'
    print(result, flush=True)


if __name__ == '__main__':
    main()
