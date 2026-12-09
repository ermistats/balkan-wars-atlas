# Serves the viewer on all interfaces (LAN) without browser caching, so every reload shows the latest files.
# Text files (JSON, GeoJSON, JS, CSS, HTML, SVG) go out gzip-compressed when the browser accepts it (3.17): the data
# is ~13 MB as plain text and ~2–3 MB compressed, which is most of the load time over Wi-Fi. The compressed bytes are
# kept in memory per file and rebuilt when the file changes; unchanged files still answer 304 to a revalidation.
import http.server, functools, os, sys, gzip, email.utils, threading, json, time

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
ROOT = os.path.dirname(os.path.abspath(__file__))
ZIP_EXT = ('.json', '.geojson', '.js', '.css', '.html', '.svg', '.txt', '.md')
_cache, _lock = {}, threading.Lock()


def gz(path, st):
    key = (path, st.st_mtime_ns, st.st_size)
    with _lock:
        hit = _cache.get(path)
        if hit and hit[0] == key:
            return hit[1]
    with open(path, 'rb') as f:
        data = gzip.compress(f.read(), compresslevel=6)
    with _lock:
        _cache[path] = (key, data)
    return data


class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        p = self.path.split('?')[0]
        if not p.startswith('/tiles/') or p.endswith('.json'):   # map tiles never change; everything else may
            self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

    def send_head(self):
        path = self.translate_path(self.path)
        if (os.path.isfile(path) and path.lower().endswith(ZIP_EXT)
                and 'gzip' in self.headers.get('Accept-Encoding', '') and 'Range' not in self.headers):
            st = os.stat(path)
            ims = self.headers.get('If-Modified-Since')
            if ims:
                try:
                    if int(st.st_mtime) <= email.utils.parsedate_to_datetime(ims).timestamp():
                        self.send_response(304)
                        self.send_header('Last-Modified', self.date_time_string(st.st_mtime))
                        self.send_header('Vary', 'Accept-Encoding')
                        self.end_headers()
                        return None
                except (TypeError, ValueError, OverflowError, IndexError):
                    pass
            data = gz(path, st)
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(path))
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Last-Modified', self.date_time_string(st.st_mtime))
            self.send_header('Vary', 'Accept-Encoding')
            self.end_headers()
            import io
            return io.BytesIO(data)
        return super().send_head()

    # ?perf mode (ui/js/perfhud.js): each summary is appended as one line to perf_log.jsonl (not in git)
    def do_POST(self):
        if self.path.split('?')[0] != '/perf':
            self.send_error(404); return
        n = min(int(self.headers.get('Content-Length') or 0), 200_000)
        body = self.rfile.read(n)
        try:
            line = json.dumps(dict(json.loads(body), ip=self.client_address[0], at=time.strftime('%H:%M:%S')), ensure_ascii=False)
            with _lock, open(os.path.join(ROOT, 'perf_log.jsonl'), 'a', encoding='utf-8') as f:
                f.write(line + chr(10))
        except (ValueError, TypeError):
            pass
        self.send_response(204); self.end_headers()

    def log_message(self, *a): pass


http.server.ThreadingHTTPServer.allow_reuse_address = True
http.server.ThreadingHTTPServer(('0.0.0.0', PORT), functools.partial(H, directory=ROOT)).serve_forever()
