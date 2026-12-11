import gzip
import io
"""Serve the generated files with clean URLs and the generated 404."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from urllib.parse import urlsplit


class BuiltSiteHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        request = urlsplit(self.path)
        target = Path(self.translate_path(request.path))
        if target.is_dir():
            self.path = request.path.rstrip("/") + "/index.html"
        elif not target.is_file() and not target.suffix:
            self.path = request.path.rstrip("/") + "/index.html"
        if not Path(self.translate_path(self.path)).is_file():
            fallback = Path(self.directory) / "404.html"
            if fallback.is_file():
                body = fallback.read_bytes()
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if self.command == "GET":
                    self.wfile.write(body)
                return None
        source = Path(self.translate_path(self.path))
        mime = self.guess_type(str(source))
        if "gzip" in self.headers.get("Accept-Encoding","") and source.suffix in {".html",".js",".css",".xml"}:
            body = gzip.compress(source.read_bytes(), compresslevel=4)
            self.send_response(200)
            self.send_header("Content-Type",mime)
            self.send_header("Content-Encoding","gzip")
            self.send_header("Vary","Accept-Encoding")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        return super().send_head()



if __name__ == "__main__":
    directory = Path(sys.argv[1] if len(sys.argv)>1 else "site-build").resolve()
    port = int(sys.argv[2]) if len(sys.argv)>2 else 42831
    with ThreadingHTTPServer(("127.0.0.1",port),partial(BuiltSiteHandler,directory=directory)) as server:
        server.serve_forever()
