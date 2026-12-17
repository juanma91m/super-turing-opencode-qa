"""Opt-in integration in an offline network namespace. No desktop or live account."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
import socket
import subprocess
import tempfile
import shutil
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
        self.wfile.write(b'''<main data-testid="ready">OK</main>
          <input type="text" data-testid="filter">
          <select data-testid="choices"><option>first</option><option>second</option></select>
          <button data-testid="show" onclick="if(document.querySelector('input').value==='test'
            && document.querySelector('select').value==='second')document.querySelector('aside').hidden=false">Show</button>
          <aside data-testid="detail" hidden>never return this text</aside>''')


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
    # Run the real bridge against disposable copies, swapping only the desktop.
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(__file__).resolve().parents[1] / 'adapters'
        folder = Path(tmp) / 'desktop'
        folder.mkdir()
        (Path(tmp) / 'opencode').mkdir()
        shutil.copyfile(source / 'opencode/desktop-worker.mjs', Path(tmp) / 'opencode/desktop-worker.mjs')
        for name in ['browser.mjs', 'qa_credentials.py']:
            shutil.copyfile(source / 'desktop' / name, folder / name)
        shutil.copyfile(source / 'desktop/worker.py', folder / 'fixture_worker.py')
        (folder / 'worker.py').write_text("""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import fixture_worker
import qa_credentials
fixture_worker.desktop_consent = lambda *_: True
class Fake:
    def lookup(self, key):
        return ['sample', 'synthetic']
qa_credentials._Desktop = Fake
fixture_worker.main()
""")
        env = {'SITE': url(site), 'QA_RUNTIME': os.environ['QA_RUNTIME'], 'PATH': '/usr/bin:/bin'}
        if os.environ.get('QA_VIRTUAL_DISPLAY') == '1':
            assert os.environ['HOME'] == '/tmp' and os.environ['XDG_RUNTIME_DIR'] == '/tmp/desktop'
            assert os.environ['WAYLAND_DISPLAY'] == 'wayland-0'
            env.update(XDG_RUNTIME_DIR='/tmp/desktop', WAYLAND_DISPLAY='wayland-0')
        subprocess.run(['/usr/bin/node', '--input-type=module', '-e', '''
import {desktopCases} from './opencode/desktop-worker.mjs';
import assert from 'node:assert/strict';
import {mock} from 'node:test';
const owner = desktopCases();
const account = {alias:'sample',project:'synthetic',environment:'lab',origin:process.env.SITE};
const settings = {loginPath:'/login',successTestId:'ready',runtime:process.env.QA_RUNTIME};
const steps = [
  {name:'filter',action:'fill',target:'filter',value:'test'},
  {name:'choice',action:'select',target:'choices',value:'second'},
  {name:'key',action:'press',target:'filter',value:'Tab'},
  {name:'show',action:'click',target:'show'},
  {name:'detail',action:'wait',target:'detail'},
];
const ctx = { sessionID:'ses_owner',steps, mode:process.env.WAYLAND_DISPLAY ? 'visible' : 'headless' };
const step = (step,extra={}) => owner.run('step',account,{...ctx,step,...extra});
try {
  assert.equal(await owner.run('login',account,ctx,settings),'submitted');
  assert.equal(await step('show',{sessionID:'ses_other'}),'blocked');
  assert.equal(await owner.run('step',{...account},{...ctx,step:'show'}),'blocked');
  assert.equal(await owner.run('login',account,ctx,settings),'blocked');
  assert.equal(await step('unlisted'),'blocked');
  assert.deepEqual(await step('snapshot'),['filter','choice','key','show']);
  for(const s of steps)assert.equal(await step(s.name),'done');
  assert((await step('snapshot')).includes('detail'));
  assert.equal(await step('close'),'closed');
  assert.equal(await step('show'),'blocked');
  if (ctx.mode === 'headless') {
    assert.equal(await owner.run('login',account,ctx,settings),'submitted');
    const controller = new AbortController();
    const pending = step('detail',{signal:controller.signal});
    controller.abort();
    assert.equal(await pending,'unconfirmed');
    assert.equal(await step('show'),'blocked');
    mock.timers.enable({apis:['setTimeout']});
    try {
      assert.equal(await owner.run('login',account,ctx,settings),'submitted');
      mock.timers.tick(600000);
      assert.equal(await step('show'),'blocked');
    } finally { mock.timers.reset(); }
  }
} finally { owner.close(); }
'''], cwd=tmp, env=env, check=True, timeout=60)
    count = 1 if 'WAYLAND_DISPLAY' in env else 3
    assert calls[2:] == [(True, '/submit', True)] * count
    if count == 3:
        print('aborted wait and idle expiry: no further steps')
    print('interactive:', 'visible' if 'WAYLAND_DISPLAY' in env else 'headless',
          'one sign-in, same page, scoped actions, no reuse after close')
    for server in [site, sink]:
        server.shutdown()
