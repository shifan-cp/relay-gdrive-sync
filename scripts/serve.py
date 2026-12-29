"""Local static preview using the production asset list."""
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = json.loads((ROOT / 'scripts/assets.json').read_text(encoding='utf-8'))
FILES = {'/' + name: ROOT / 'web' / name for name in ASSETS['web'] if name != '_headers'}
FILES['/README.md'] = ROOT / 'README.md'
for name in ASSETS['screenshots']:
    FILES['/docs/screenshots/' + name] = ROOT / 'docs/screenshots' / name
for path, page in {'/': 'index', '/privacy': 'privacy', '/terms': 'terms'}.items():
    FILES[path] = FILES['/' + page + '.html']


class Relay(SimpleHTTPRequestHandler):
    extensions_map = {
        '.mjs': 'text/javascript',
        '.webmanifest': 'application/manifest+json',
        '.md': 'text/plain; charset=utf-8',
    }

    def translate_path(self, path):
        return str(FILES[path.partition('?')[0]])

    def send_head(self):
        if self.path.partition('?')[0] not in FILES:
            self.send_error(404)
            return None
        return super().send_head()


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 8765), Relay)
    print('Open http://localhost:8765 in Chrome. Press Ctrl+C to stop.')
    server.serve_forever()
