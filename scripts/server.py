from http import HTTPStatus
from io import BytesIO
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import re
import sys
from urllib.parse import unquote, urlsplit

PROJECT = Path(__file__).resolve().parents[1]
PAGES = {"index.html", "admin.html", "packing-slip.html", "design-preview.html"}
ROOT_FILES = PAGES | {
    "app.js", "admin.js", "logo.jpg", "robots.txt", "sitemap.xml",
    "admin-workspace.css", "commerce.css", "design-preview.css",
    "foundation.css", "public-content.css", "storefront.css", "studios.css",
}
ASSET_TYPES = {".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".svg"}
FILE_PATH = re.compile(r"[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9]+")


class LocalDemoServer(ThreadingHTTPServer):
    request_queue_size = 128
    demo_host = None

    def handle_error(self, request, client_address):
        error = sys.exc_info()[1]
        if not isinstance(error, (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            super().handle_error(request, client_address)


class LocalDemoHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PROJECT), **kwargs)

    def send_head(self):
        port = self.server.server_port
        allowed_hosts = {"127.0.0.1", "localhost", f"127.0.0.1:{port}", f"localhost:{port}"}
        demo_host = self.server.demo_host
        if demo_host:
            allowed_hosts.update({demo_host, f"{demo_host}:443"})
        hosts = self.headers.get_all("Host", [])
        if len(hosts) != 1 or hosts[0].lower() not in allowed_hosts:
            self.send_error(HTTPStatus.FORBIDDEN)
            return None

        try:
            url = urlsplit(self.path)
            path = unquote(url.path, errors="strict").removeprefix("/")
        except (UnicodeError, ValueError):
            self.send_error(HTTPStatus.BAD_REQUEST)
            return None
        if not url.scheme and not url.netloc and url.path == "/":
            path = "admin.html" if demo_host else "index.html"
        if demo_host and path in {"index.html", "app.js", "design-preview.html", "design-preview.css", "sitemap.xml"}:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        folder, _, _ = path.partition("/")
        extension = Path(path).suffix
        allowed = (
            path in ROOT_FILES or path == "dist/styles.css"
            or folder == "src" and extension == ".js"
            or folder in {"catalog", "assets"} and extension in ASSET_TYPES
        )
        if url.scheme or url.netloc or not FILE_PATH.fullmatch(path) or not allowed:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        target = PROJECT / path
        if target.resolve() != target or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        self.path = "/" + path
        if demo_host and path in {"admin.html", "packing-slip.html"}:
            meta = f'<meta name="stickify21-demo-origin" content="https://{demo_host}">'
            page = target.read_text(encoding="utf-8").replace("<head>", "<head>" + meta, 1)
            page = page.replace('href="index.html"', 'href="https://zeyadahmed192005-crypto.github.io/stickify21-test/"')
            page = page.replace("Local demo. This screen controls sample data in this browser.",
                                "Private demo. Edits to sample data stay in this browser.")
            body = page.encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return BytesIO(body)
        return super().send_head()

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        )
        if self.path.removeprefix("/") in PAGES:
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    demo_host = None
    if sys.argv[2:] == ["--codespaces-admin"]:
        name = os.environ.get("CODESPACE_NAME", "")
        domain = os.environ.get("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN")
        if os.environ.get("CODESPACES") != "true" or domain != "app.github.dev" or not re.fullmatch("[a-z0-9-]+", name):
            sys.exit("The hosted admin demo requires GitHub Codespaces.")
        demo_host = f"{name}-{port}.{domain}"
    with LocalDemoServer(("127.0.0.1", port), LocalDemoHandler) as httpd:
        httpd.demo_host = demo_host
        print(f"Starting local demo on http://127.0.0.1:{httpd.server_port}", flush=True)
        httpd.serve_forever()
