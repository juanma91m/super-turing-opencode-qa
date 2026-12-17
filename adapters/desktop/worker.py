"""Single-use child of the trusted approval gate. No network or listener."""
import json
import os
from pathlib import Path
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


def desktop_consent(op, account):
    # A standalone pipe is not proof of an OpenCode approval. Never let a
    # caller with stdin alone use this helper to read or delete a saved account.
    if op == 'register':
        return True  # Both values must be entered in scoped desktop dialogs.
    if not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
        return False
    action = {'login': 'Usar una vez', 'forget': 'Eliminar'}[op]
    message = f'{action}: {account.project}/{account.environment} · {account.alias} · {account.origin}'
    result = subprocess.run(['/usr/bin/zenity', '--question', '--default-cancel', '--no-markup',
                             '--title', 'QA', '--text', message],
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            env={**os.environ, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'}, timeout=60)
    return result.returncode == 0


def run(request):
    op = request['op']
    account = Account(**request['account'])
    if not desktop_consent(op, account):
        return 'cancelled'
    pending = [(op, account)]

    def consume(action, reference):
        return bool(pending) and pending.pop() == (action, reference)

    if op != 'login':
        return operate(account, op, confirm=consume)
    with tempfile.TemporaryDirectory(dir='/dev/shm', prefix='qa-') as home:
        env = {'HOME': home, 'TMPDIR': home, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'}
        with subprocess.Popen(['/usr/bin/node', str(HERE / 'browser.mjs')],
                              env=env, cwd=home, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, text=True) as process:
            try:
                browser = Browser(process, account.origin, request['browser'])
                return operate(account, op, confirm=consume, browser=browser)
            finally:
                process.stdin.close()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()


if __name__ == '__main__':
    try:
        result = run(json.loads(sys.stdin.read(8192)))
    except Exception:
        result = 'unconfirmed'
    sys.stdout.write(result)
