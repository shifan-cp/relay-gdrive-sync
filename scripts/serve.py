from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
root = Path(__file__).resolve().parents[1]
os.chdir(root / 'web')
class Relay(SimpleHTTPRequestHandler):
    extensions_map = {'.mjs':'text/javascript','.webmanifest':'application/manifest+json','.md':'text/plain; charset=utf-8'}
    def translate_path(self, path):
        if path.split('?')[0] in {'/README.md','/relay-send.png','/relay-receive.png'}:
            return str(root / path.split('?')[0][1:])
        return super().translate_path(path)

    def send_head(self):
        if self.path in ('/privacy','/terms'):
            self.path += '.html'
        if self.path.split('?')[0] not in {'/', '/index.html','/app.mjs','/transfer.mjs','/queue.mjs','/mobile.mjs','/staging.mjs','/sha256.mjs','/folders.mjs','/jobs.mjs','/privacy.html','/terms.html','/plan.mjs','/sw.js','/manifest.webmanifest','/192.png','/512.png','/README.md','/relay-send.png','/relay-receive.png'}:
            self.send_error(404)
            return
        return super().send_head()
if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 8765), Relay)
    print('Open http://localhost:8765 in Chrome. Press Ctrl+C to stop.')
    server.serve_forever()
