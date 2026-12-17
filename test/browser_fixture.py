"""Opt-in integration in an offline network namespace. No desktop or live account."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
import socket
from pathlib import Path
import sys
from threading import Thread
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'adapters' / 'desktop'))
import worker
import qa_credentials as qa

assert os.readlink('/proc/self/ns/net') != os.environ['QA_HOST_NET_NS']
assert {name for _, name in socket.if_nameindex()} == {'lo'}
calls = []


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        assert self.server is site
        dest = other if self.path == '/foreign' else ''
        body = f'''<form method="post" action="{dest}/submit">
          <input name="u" autocomplete="username"><input type="password" name="p">
          <button type="submit">Enter</button></form>'''
        if self.path == '/ambiguous':
            body += body
        if self.path == '/mfa':
            body += '<input autocomplete="one-time-code">'
        if self.path == '/redirect':
            body = body.replace('/submit', '/redirect')
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(body.encode())

    def do_POST(self):
        calls.append((self.server is site, self.path,
                      self.rfile.read(int(self.headers['Content-Length'])) == b'u=sample&p=synthetic'))
        if self.path == '/redirect':
            self.send_response(307)
            self.send_header('Location', other + '/other')
        else:
            self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(b'<main data-testid="ready">OK</main>')


def url(server):
    return 'http://127.0.0.1:' + str(server.server_port)


with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as site, \
        ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as sink, patch.object(qa, '_Desktop') as desktop, \
        patch.object(worker, 'desktop_consent', return_value=True):
    other = url(sink)
    for server in [site, sink]:
        Thread(target=server.serve_forever, daemon=True).start()
    desktop.return_value.lookup.return_value = ['sample', 'synthetic']
    for route, expected in [('foreign', 'blocked'), ('ambiguous', 'blocked'), ('mfa', 'blocked'),
                            ('login', 'submitted'), ('redirect', 'unconfirmed')]:
        result = worker.run({
            'account': dict(project='synthetic', environment='test', origin=url(site), alias='sample'),
            'op': 'login',
            'browser': dict(runtime=os.environ['QA_RUNTIME'], loginPath='/' + route, successTestId='ready'),
        })
        print(route, result)
        assert result == expected
        if expected == 'blocked':
            desktop.return_value.lookup.assert_not_called()
    assert desktop.return_value.lookup.call_count == 2
    assert calls == [(True, '/submit', True), (True, '/redirect', True)]
    for server in [site, sink]:
        server.shutdown()
