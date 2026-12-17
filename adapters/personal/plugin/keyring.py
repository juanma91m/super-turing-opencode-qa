"""Local test accounts in the desktop Secret Service. Never returns data to OpenCode."""
import json
import os
from pathlib import Path
import re
import stat

ALIAS = re.compile(r'[a-z0-9][a-z0-9_-]{0,47}')
USER = re.compile(r'[^\x00-\x1f\x7f]{1,128}')


def valid_alias(value):
    return isinstance(value, str) and bool(ALIAS.fullmatch(value))


def valid_user(value):
    return isinstance(value, str) and bool(USER.fullmatch(value)) and value == value.strip()


class Accounts:
    def __init__(self):
        if not os.environ.get('DBUS_SESSION_BUS_ADDRESS'):
            bus = Path('/run/user') / str(os.getuid()) / 'bus'
            info = bus.lstat()
            if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
                raise RuntimeError('No se encontró el llavero de la sesión local.')
            os.environ['DBUS_SESSION_BUS_ADDRESS'] = f'unix:path={bus}'
        import gi
        gi.require_version('Secret', '1')
        from gi.repository import Secret
        self.secret = Secret
        self.schema = Secret.Schema.new('io.opencode.QATestAccount', Secret.SchemaFlags.NONE,
                                        {'alias': Secret.SchemaAttributeType.STRING})

    def attributes(self, alias):
        if not valid_alias(alias):
            raise ValueError('Alias inválido')
        return {'alias': alias}

    def put(self, alias, user, password, *, session=False):
        if not valid_user(user) or not isinstance(password, str) or not password:
            return False
        return self.secret.password_store_sync(
            self.schema, self.attributes(alias),
            self.secret.COLLECTION_SESSION if session else self.secret.COLLECTION_DEFAULT,
            f'OpenCode QA: {alias}', json.dumps({'user': user, 'password': password}), None,
        )

    def get(self, alias):
        value = self.secret.password_lookup_sync(self.schema, self.attributes(alias), None)
        if value is None:
            return None
        record = json.loads(value)
        if not valid_user(record['user']) or not isinstance(record['password'], str) or not record['password']:
            raise ValueError('Cuenta QA inválida')
        return record

    def forget(self, alias):
        return self.secret.password_clear_sync(self.schema, self.attributes(alias), None)
