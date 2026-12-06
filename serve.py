# Serves the viewer on all interfaces (LAN) without browser caching, so every reload shows the latest files.
import http.server, functools, os, sys
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
ROOT = os.path.dirname(os.path.abspath(__file__))

class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        p = self.path.split('?')[0]
        if not p.startswith('/tiles/') or p.endswith('.json'):   # map tiles never change; everything else may
            self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()
    def log_message(self, *a): pass

http.server.ThreadingHTTPServer.allow_reuse_address = True
http.server.ThreadingHTTPServer(('0.0.0.0', PORT), functools.partial(H, directory=ROOT)).serve_forever()
