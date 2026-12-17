"""Optional Linux QA account adapter. Import only inside a trusted local worker."""

from dataclasses import dataclass
import hashlib
from ipaddress import IPv4Address
import json
import os
import re
import subprocess
from urllib.parse import urlsplit


@dataclass(frozen=True)
class Account:
    """One entry from the consumer's approved catalog, never from a test plan."""

    project: str
    environment: str
    origin: str
    alias: str

    def __post_init__(self):
        for label in (self.project, self.environment, self.alias):
            if not isinstance(label, str) or not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,47}', label):
                raise ValueError('Invalid catalog reference')
        if not isinstance(self.origin, str) or not re.fullmatch(r'https?://(?:[a-z0-9.-]{1,253}|\[::1\])(?::[0-9]{1,5})?', self.origin):
            raise ValueError('Canonical origin required')
        url = urlsplit(self.origin)
        host = url.hostname or ''
        if host != '::1' and not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
                                    for label in host.split('.')):
            raise ValueError('Invalid host')
        # Browsers normalize abbreviated, hex and octal IPv4 forms.
        if re.fullmatch(r'[0-9]+|0x[0-9a-f]*', host.rsplit('.', 1)[-1]):
            if str(IPv4Address(host)) != host:
                raise ValueError('Canonical IPv4 required')
        if url.scheme == 'http' and host not in ('localhost', '127.0.0.1', '::1'):
            raise ValueError('HTTPS required outside loopback')
        default = 443 if url.scheme == 'https' else 80
        port = '' if url.port in (None, default) else f':{url.port}'
        authority = '[::1]' if host == '::1' else host
        if url.port == 0 or self.origin != f'{url.scheme}://{authority}{port}':
            raise ValueError('Canonical origin required')

    def key(self):
        scope = json.dumps([self.project, self.environment, self.origin, self.alias])
        return hashlib.sha256(scope.encode('ascii')).hexdigest()


class _Desktop:
    """No plaintext fallback, legacy alias lookup or account enumeration."""

    def __init__(self):
        import gi
        gi.require_version('Secret', '1')
        from gi.repository import Secret

        self.api = Secret
        self.schema = Secret.Schema.new(
            'io.opencode.QATestAccount.ScopedV1', Secret.SchemaFlags.NONE,
            {'scope': Secret.SchemaAttributeType.STRING},
        )

    def prompt(self, account, field):
        env = {k: os.environ[k] for k in ('DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR',
                                         'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS') if os.environ.get(k)}
        if not (env.get('DISPLAY') or env.get('WAYLAND_DISPLAY')):
            return None
        title = f'QA · {account.project}/{account.environment} · {account.alias} · {account.origin} · {field}'
        result = subprocess.run(
            ['/usr/bin/zenity', '--password', '--title', title],
            env={**env, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'},
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=120, check=False,
        )
        if result.returncode or len(result.stdout) > 4096:
            return None
        return result.stdout.decode('utf-8').removesuffix('\n')

    def store(self, key, record):
        return self.api.password_store_sync(
            self.schema, {'scope': key}, self.api.COLLECTION_DEFAULT,
            'QA test account', json.dumps(record), None,
        )

    def lookup(self, key):
        value = self.api.password_lookup_sync(self.schema, {'scope': key}, None)
        return None if value is None else json.loads(value)

    def remove(self, key):
        return self.api.password_clear_sync(self.schema, {'scope': key}, None)


def _valid(text):
    return isinstance(text, str) and 0 < len(text) < 4096 and not any(c in text for c in '\0\r\n')


def operate(account, operation, *, confirm, browser=None):
    """Run one confirmed operation. Only fixed statuses may cross the worker boundary."""
    if type(account) is not Account or operation not in ('register', 'login', 'forget'):
        return 'blocked'
    try:
        if confirm(operation, account) is not True:
            return 'cancelled'
        if operation == 'login' and (browser is None or browser.ready_origin() != account.origin):
            return 'blocked'
        desktop = _Desktop()
        key = account.key()
        if operation == 'forget':
            return 'removed' if desktop.remove(key) else 'unconfirmed'
        if operation == 'register':
            user = desktop.prompt(account, 'Usuario de prueba')
            if not _valid(user) or not user.strip():
                return 'cancelled'
            password = desktop.prompt(account, 'Contraseña de prueba')
            if not _valid(password):
                return 'cancelled'
            return 'stored' if desktop.store(key, [user, password]) else 'unconfirmed'
        record = desktop.lookup(key)
        if record is None:
            return 'missing'
        if not isinstance(record, list) or len(record) != 2 or not all(map(_valid, record)) or not record[0].strip():
            return 'blocked'
        # Lookup can block on a desktop dialog. Check again before handing
        # anything to the isolated driver; it must recheck at the point of use.
        if browser.ready_origin() != account.origin:
            return 'blocked'
        submitted = browser.submit_once(account.origin, *record)
        return 'submitted' if submitted is True else 'unconfirmed'
    except Exception:
        # No backend errors, browser output, account data or automatic retries.
        return 'unconfirmed'
