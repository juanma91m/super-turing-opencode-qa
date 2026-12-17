"""Real pinned Chromium; fixture loopback namespace only, never user credentials."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread

root = Path(__file__).resolve().parent
assets = Path(os.environ['QA_TEST_SCRIPTS'])
assert os.readlink('/proc/self/ns/net') != os.environ['QA_HOST_NET_NS']
assert assets.is_absolute() and assets.resolve(strict=True) == assets
sys.path[:0] = [str(root / 'plugin'), str(assets)]
from local_qa import Worker, login_origin, private_browser
from playwright_mode_router import PlaywrightUpstream

binding = json.loads((assets / 'playwright-runtime.json').read_text())
node = binding['node']['file'], binding['node']['sha256']


secret = 'synthetic-only_-"\\'
user = 'qa.fixture'
calls = []


class Page(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path != '/auth/signin':
            self.send_error(404)
            return
        if self.server.redirect and self.headers['Host'].startswith('localhost:'):
            self.send_response(302)
            self.send_header('Location',f'http://127.0.0.1:{self.server.server_port}/auth/signin')
            self.end_headers()
            return
        html = """
        <title>OpenCode QA fixture</title>
        <form><label>Nombre de usuario<input id="usuario" name="usuario"></label>
        <input id="contraseña" name="contraseña" type="password"><button type="submit">Ingresar</button></form>
        <script>
        const form=document.querySelector("form");
        form.onsubmit=e=>{
          if(!e.defaultPrevented || form.elements[0].value!==USERNAME || form.elements[1].value!==PASSWORD)return;
          form.outerHTML='<button>Abrir drawer</button><p></p>';
          document.querySelector("button").onclick=()=>document.querySelector("p").textContent="Drawer abierto";
        }
        </script>
        """.replace('USERNAME',json.dumps(user)).replace('PASSWORD',json.dumps(secret))
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(html.encode())


def lookup(alias):
    assert alias == 'fixture'
    calls.append(alias)
    return {'user':user,'password':secret}


with TemporaryDirectory(prefix='qa-fixture-',dir=os.environ['QA_CHROME_TMP']) as tmp:
    os.environ.update(PLAYWRIGHT_MCP_CLI=binding['cli'],PLAYWRIGHT_MCP_EXECUTABLE_PATH=binding['browser'],
                      TMPDIR=os.environ['QA_CHROME_TMP'],PLAYWRIGHT_MCP_OUTPUT_DIR=tmp)
    for port in (13057,13058):
        mode = 'visible' if port == 13058 and os.environ.get('QA_TEST_VISIBLE') == '1' else 'headless'
        with ThreadingHTTPServer(('127.0.0.1',port),Page) as server:
            server.redirect=False
            Thread(target=server.serve_forever,daemon=True).start()
            url=f'http://localhost:{port}/auth/signin'
            def worker():
                return Worker(private_browser(PlaywrightUpstream,login_origin(url),node,mode),url,lookup)
            browser=worker()
            try:
                command=browser.browser._command()
                assert '--isolated' in command and '--user-data-dir' not in command
                assert ('--headless' in command) == (mode=='headless')
                outcome=browser.run('login',{'alias':'fixture'})
                assert browser.open and secret not in outcome, outcome
                if mode=='visible':
                    assert browser.private('() => /HeadlessChrome/i.test(navigator.userAgent) ? "fuera" : "app"')=='app'
                    if os.environ.get('DISPLAY'):
                        windows=subprocess.check_output(['xwininfo','-root','-tree'],text=True,timeout=5)
                        assert 'OpenCode QA fixture' in windows, 'No se creó la ventana visible de QA'
                    else:
                        assert os.environ.get('WAYLAND_DISPLAY'), 'No se usó un compositor gráfico'
                snapshot=browser.run('snapshot',{})
                ref=re.search(r'button "Abrir drawer" \[ref=(e\d+)\]',snapshot)
                assert ref and secret not in snapshot
                browser.run('click',{'target':ref[1]})
                assert 'Drawer abierto' in browser.run('snapshot',{})
                browser.state=lambda: 'app'
                browser.call=lambda *args,**kwargs: {'content':[{'type':'text','text':json.dumps(secret)}]}
                assert browser.run('snapshot',{}) is None and not browser.open
            finally:
                browser.browser.stop()
            if port==13058:
                server.redirect=True
                browser=worker()
                try:
                    assert 'No se usó' in browser.run('login',{'alias':'fixture'}) and not browser.open
                finally:
                    browser.browser.stop()
            server.shutdown()
    assert calls==['fixture','fixture']
    assert not any(secret.encode() in p.read_bytes() for p in Path(tmp).rglob('*') if p.is_file())
print('Chromium: mismo alias en 13057 y 13058, drawer interactivo, redirección sin consulta al llavero.'
      + (' Ejecución gráfica visible verificada.' if os.environ.get('QA_TEST_VISIBLE') == '1' else ''),flush=True)
