"""Private local QA browser worker. Secrets never enter model-visible RPC."""
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from keyring import Accounts, valid_alias, valid_user

UI = {'snapshot', 'click', 'type', 'select_option', 'press_key', 'wait_for'}
DOM = r"""
    const here = location.origin === expected && window === window.top;
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === "visible";
    const fields = (form, selector) => [...form.querySelectorAll(selector)].filter(el =>
      el.form === form && visible(el) && !el.matches(":disabled") && !el.readOnly);
    const passwordVisible = () => [...document.querySelectorAll('input[type="password"]')].some(visible);
    const mfa = () => /(?:^|\/)(?:setup-)?(?:2fa|mfa|otp)(?:\/|$)/i.test(location.pathname) ||
      [...document.querySelectorAll('input[autocomplete="one-time-code"],input[id*="otp" i],.ant-otp')].some(visible);
    const pick = () => {
      if (!here || mfa()) return [];
      const matches = [];
      for (const form of document.forms) {
        if (form.target || new URL(form.action).origin !== expected) continue;
        const passwords = fields(form, 'input[type="password"]');
        const users = fields(form, 'input[type="text"],input[type="email"],input[type="tel"],input[type="number"],input:not([type])');
        const named = users.filter(el => /(?:^|\s)username(?:\s|$)/i.test(el.autocomplete) ||
          /^(?:user(?:name)?|usuario|login|identifier|email|correo|nif|dni)$/i.test(el.name) ||
          /^(?:user(?:name)?|usuario|login|identifier|email|correo|nif|dni)$/i.test(el.id));
        const submit = fields(form, 'button[type="submit"],button:not([type]),input[type="submit"]');
        if (passwords.length === 1 && named.length === 1 && submit.length === 1 &&
            !passwords[0].value && !['formaction','formmethod','formtarget','formenctype'].some(k => submit[0].hasAttribute(k))) {
          matches.push({form, user:named[0], pass:passwords[0], submit:submit[0]});
        }
      }
      return matches.length === 1 ? [matches[0]] : [];
    };
    const state = () => !here ? "fuera" : mfa() ? "mfa" :
      pick().length === 1 ? "lista" : passwordVisible() ? "acceso" : "app";
"""


def login_origin(url):
    if not isinstance(url, str) or len(url) > 512 or re.search(r'[\x00-\x20\x7f\\]', url):
        raise ValueError('URL de ingreso inválida')
    item = urlsplit(url)
    if (item.scheme not in ('http', 'https') or not item.hostname or item.username is not None or
            '?' in url or '#' in url or (item.scheme == 'http' and item.hostname not in ('localhost', '127.0.0.1', '::1'))):
        raise ValueError('El destino debe ser HTTPS o HTTP en loopback')
    host = f'[{item.hostname}]' if ':' in item.hostname else item.hostname
    default = 443 if item.scheme == 'https' else 80
    port = f':{item.port}' if item.port not in (None, default) else ''
    return f'{item.scheme}://{host}{port}'


def prompt(label):
    desktop = ('DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS')
    env = {key: os.environ[key] for key in desktop if os.environ.get(key)}
    if not (env.get('DISPLAY') or env.get('WAYLAND_DISPLAY')):
        return None
    env.update(HOME=os.environ.get('HOME', str(Path.home())), PATH='/usr/bin:/bin', LANG='C.UTF-8')
    try:
        reply = subprocess.run(
            ['/usr/bin/zenity', '--password', '--title', label],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            env=env, timeout=120, check=False,
        )
        if reply.returncode or len(reply.stdout) > 4096:
            return None
        value = reply.stdout.decode('utf-8').removesuffix('\n').removesuffix('\r')
        return value if value and not any(c in value for c in '\n\r\0') else None
    except (OSError, UnicodeError, subprocess.TimeoutExpired):
        return None


def expression(origin, body, asynchronous=False):
    return ('async ' if asynchronous else '') + '() => { const expected = ' + json.dumps(origin) + ';' + DOM + body + '}'


def login_expression(origin, user, secret):
    return expression(origin, r'''
      const [selected] = pick();
      if (!selected) return "bloqueado";
      const {form,user,pass,submit} = selected;
      const set = (el, value) => {
        el.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);
        el.dispatchEvent(new Event("input",{bubbles:true}));
        el.dispatchEvent(new Event("change",{bubbles:true}));
        el.blur();
      };
      // AntD handles the submit event. Never let a native form fallback put
      // the password in a request URL if the React handler is not attached.
      const preventNative = event => {
        if (form.method !== "post" || form.target || new URL(form.action).origin !== expected ||
            ['formaction','formmethod','formtarget','formenctype'].some(k => submit.hasAttribute(k))) event.preventDefault();
      };
      form.addEventListener("submit", preventNative, true);
      try {
        set(user,''' + json.dumps(user) + '); set(pass,' + json.dumps(secret) + r''');
        if (new URL(form.action).origin !== expected || form.target ||
            ['formaction','formmethod','formtarget','formenctype'].some(k => submit.hasAttribute(k))) return "bloqueado";
        submit.click();
        for (let i=0; i<60; i++) {
          const current = state();
          if (current === "mfa" || current === "fuera" || current === "app") return current;
          await new Promise(resolve => setTimeout(resolve,250));
        }
        return "sin_verificar";
      } finally {
        form.removeEventListener("submit", preventNative, true);
        if (pass.isConnected)
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(pass,"");
      }
    ''', True)


class Worker:
    def __init__(self, browser, url, lookup):
        self.browser = browser
        self.url = url
        self.origin = login_origin(url)
        self.lookup = lookup
        self.open = False
        self.withhold = ()

    def rpc(self, method, params):
        # Neither in-band logs nor upstream requests/results of private calls are relayed.
        request_id = uuid.uuid4().hex
        self.browser.send({'jsonrpc': '2.0', 'id': request_id, 'method': method, 'params': params})
        for _ in range(64):
            response = self.browser.receive()
            if response.get('id') == request_id and 'error' not in response:
                result = response.get('result')
                return result if isinstance(result, dict) and not result.get('isError') else None
            if 'id' in response:
                break
        return None

    def call(self, name, **args):
        return self.rpc('tools/call', {'name': 'browser_' + name, 'arguments': args})

    def private(self, expression):
        result = self.call('evaluate', function=expression)
        known = r'^### Result\r?\n("(?:fuera|app|acceso|mfa|lista|bloqueado|sin_verificar)")\r?$'
        values = [match[1] for block in (result or {}).get('content', [])
                  if block.get('type') == 'text'
                  for match in re.finditer(known, block['text'], re.M)]
        return json.loads(values[0]) if len(values) == 1 else None

    def state(self):
        return self.private(expression(self.origin, 'return state();'))

    def login(self, alias):
        if self.open or not valid_alias(alias):
            return None
        if not self.rpc('initialize', {'protocolVersion': '2024-11-05', 'capabilities': {},
                                           'clientInfo': {'name': 'personal-qa', 'version': '1'}}):
            return None
        self.browser.send({'jsonrpc': '2.0', 'method': 'notifications/initialized', 'params': {}})
        if not self.call('navigate', url=self.url):
            return 'No se pudo abrir el destino. No se usó la cuenta guardada.'
        for _ in range(12):
            state = self.state()
            if state in ('lista','fuera','mfa'):
                break
            time.sleep(.25)
        if self.state() != 'lista':
            return 'No hay un formulario de ingreso identificable en el origen aprobado. No se usó la cuenta guardada.'
        account = self.lookup(alias)
        if account is None:
            return 'Ese alias no está registrado en el llavero. Registralo una vez con op=register.'
        # A test page can echo a submitted value in later UI output. Refuse
        # the entire response rather than returning a partially redacted view.
        password = account['password']
        self.withhold = (password, json.dumps(password)[1:-1], json.dumps(password, ensure_ascii=False)[1:-1])
        status = self.private(login_expression(self.origin, account['user'], password))
        del account
        if status in (None, 'app', 'mfa'):
            # A full navigation can destroy the private evaluation context.
            # Recheck the pinned top-level page; never expose its raw error.
            status = self.state()
        if status == 'mfa':
            return 'El sitio pide un segundo factor. No se completó el ingreso ni se omitió el MFA.'
        self.open = status == 'app'
        if not self.open:
            return 'No se confirmó el ingreso. El navegador se cerró; no reintentes automáticamente.'
        return ('El formulario se envió y salió de la pantalla de acceso. '
                'Verificá la pantalla y la cuenta de prueba antes de seguir; esto no acredita el caso.')

    def run(self, operation, args):
        if operation == 'login':
            return self.login(args['alias'])
        if not self.open or operation not in UI or self.state() != 'app':
            self.open = False
            return None
        result = self.call(operation, **args)
        if self.state() != 'app':
            self.open = False
            return None
        if not result:
            return 'No se pudo ejecutar la acción de interfaz. Tomá un snapshot nuevo si cambió la vista.'
        # No snapshots from the secret-bearing RPC or artifact payloads.
        text = '\n'.join(block['text'] for block in result.get('content', []) if block.get('type') == 'text')
        if any(value in text for value in self.withhold):
            self.open = False
            return None
        return text[:24000] or 'Acción de interfaz ejecutada. Verificá el resultado con snapshot si hace falta.'


def private_browser(base, origin, node, mode='headless'):
    if mode not in ('headless', 'visible'):
        raise ValueError('Modo de QA no válido')
    # Both modes are isolated and share the same guards; no persistent demo profile.
    class PrivateBrowser(base):
        def __init__(self):
            super().__init__(node)
            self.mode = mode

        def _command(self):
            return [*super()._command(), '--codegen', 'none', '--snapshot-mode', 'none',
                    '--allowed-origins', origin, '--block-service-workers',
                    '--timeout-navigation', '15000', '--timeout-action', '8000']

        def start(self):
            if self.process is None:
                # Inherit the worker process group for bounded cleanup on interrupt.
                # The pinned MCP otherwise infers headless on Linux without DISPLAY,
                # even when the user has a Wayland desktop.
                env = {**os.environ, 'PLAYWRIGHT_MCP_HEADLESS': '0' if self.mode == 'visible' else '1'}
                self.process = subprocess.Popen(self._command(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                                stderr=subprocess.DEVNULL, text=True, bufsize=1, env=env)

        def stop(self):
            if self.process is not None:
                self.process.terminate()
                self.process.wait(timeout=3)

    return PrivateBrowser()


def respond(text, opened=False):
    print(json.dumps({'open': opened, 'text': text}), flush=True)


def main():
    request = json.loads(sys.stdin.readline())
    operation, args = request['op'], request['args']
    if operation in ('register','forget'):
        alias = args['alias']
        if not valid_alias(alias):
            return
        accounts = Accounts()
        if operation == 'forget':
            respond('Cuenta de prueba eliminada.' if accounts.forget(alias) else 'No se encontró ese alias.')
            return
        user = args['user']
        if not valid_user(user):
            return
        secret = prompt(f'Guardar cuenta de prueba «{alias}» · usuario {user}')
        if secret is None:
            respond('Registro cancelado o escritorio local no disponible. No se guardó nada.')
            return
        if accounts.put(alias,user,secret):
            respond(f'Cuenta de prueba guardada como «{alias}». Podés reutilizarla sin volver a escribir la clave.')
        else:
            respond('El llavero no confirmó el registro. No se guardó en otro lugar.')
        return
    if operation != 'login':
        return
    url = args['url']
    origin = login_origin(url)
    mode = args.get('mode', 'headless')
    # Private release layout: bundle/qa/qa-browser/ beside the profile HOME.
    standard = Path(__file__).resolve().parents[3] / 'home/.config/opencode/scripts'
    if standard.resolve(strict=True) != standard:
        raise ValueError('Se requiere el dispatcher gestionado')
    sys.path.insert(0, str(standard))
    from playwright_runtime import environment
    from playwright_mode_router import PlaywrightUpstream

    binding = json.loads((standard / 'playwright-runtime.json').read_text())
    if not binding.get('managed_root') or binding['version'] != '0.0.86':
        raise ValueError('Se requiere el runtime gestionado')
    node = binding['node']['file'], binding['node']['sha256']
    env = environment(binding, os.environ)
    if mode == 'visible' and not (env.get('DISPLAY') or env.get('WAYLAND_DISPLAY')):
        respond('El modo visible requiere abrir OpenCode desde el escritorio local. No se usó la cuenta guardada.')
        return
    with tempfile.TemporaryDirectory(prefix='personal-qa-', dir=env['TMPDIR']) as scratch:
        env['PLAYWRIGHT_MCP_OUTPUT_DIR'] = scratch
        os.environ.clear()
        os.environ.update(env)
        worker = Worker(private_browser(PlaywrightUpstream, origin, node, mode), url, lambda alias: Accounts().get(alias))
        try:
            while True:
                result = worker.run(request['op'], request['args'])
                respond(result, worker.open)
                if not worker.open:
                    break
                line = sys.stdin.readline()
                if not line:
                    break
                request = json.loads(line)
        finally:
            worker.browser.stop()


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        main()
    except Exception:
        # Do not log exceptions originating in the browser or credential path.
        raise SystemExit(1) from None
