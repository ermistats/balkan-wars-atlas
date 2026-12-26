# Serves the viewer on all interfaces (LAN) without browser caching, so every reload shows the latest files.
# Text files (JSON, GeoJSON, JS, CSS, HTML, SVG) go out gzip-compressed when the browser accepts it (3.17): the data
# is ~13 MB as plain text and ~2–3 MB compressed, which is most of the load time over Wi-Fi. The compressed bytes are
# kept in memory per file and rebuilt when the file changes; unchanged files still answer 304 to a revalidation.
import email.utils, functools, gzip, http.server, io, json, os, shutil, socket, sys, threading, time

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
        if p.startswith('/tiles_dig') and not p.endswith('.json'):
            # 3.23 the baked squares: served from the browser's cache at once, checked again in the background (a
            # patched square shows from the next load on), so moving the map never waits on a round trip per square
            self.send_header('Cache-Control', 'max-age=3600, stale-while-revalidate=604800')
        else:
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
            return io.BytesIO(data)
        return super().send_head()

    # in small pieces: one send of a whole file stalls now and then on a Windows loopback connection
    def copyfile(self, source, outputfile):
        shutil.copyfileobj(source, outputfile, 32768)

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


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    # the map asks for dozens of squares at once: the default queue of 5 waiting connections drops the rest on Windows
    request_queue_size = 256
    # "localhost" is tried over IPv6 first: answer there too, so no request waits for the fallback to IPv4
    address_family = socket.AF_INET6

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()

    # 3.23: the map drops the squares it no longer needs mid-download (a fast pan or zoom): no traceback for those
    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


Server(('::', PORT), functools.partial(H, directory=ROOT)).serve_forever()
