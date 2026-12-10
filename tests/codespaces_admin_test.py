import os
import socket
import subprocess
import sys
import time
import unittest
from http.client import HTTPConnection
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class CodespacesAdminTest(unittest.TestCase):
    def test_admin_only_and_scoped_origin(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        host = f"stickify-demo-{port}.app.github.dev"
        env = {**os.environ, "CODESPACES": "true", "CODESPACE_NAME": "stickify-demo",
               "GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN": "app.github.dev"}
        server = subprocess.Popen([sys.executable, "scripts/server.py", str(port), "--codespaces-admin"],
                                  cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(server.wait, 5)
        self.addCleanup(server.terminate)

        def get(path, request_host=host):
            with HTTPConnectionContext(port) as connection:
                connection.request("GET", path, headers={"Host": request_host})
                response = connection.getresponse()
                return response.status, response.read().decode()

        for _ in range(30):
            try:
                status, page = get("/")
                break
            except OSError:
                time.sleep(0.1)
        else:
            self.fail("Demo server did not start")

        self.assertEqual(status, 200)
        self.assertIn(f'name="stickify21-demo-origin" content="https://{host}"', page)
        self.assertIn("STICKIFY 21 | Admin", page)
        self.assertEqual(get("/packing-slip.html")[0], 200)
        self.assertEqual(get("/src/domain/auth.js")[0], 200)
        self.assertEqual(get("/index.html")[0], 404)
        self.assertEqual(get("/app.js")[0], 404)
        self.assertEqual(get("/.git/config")[0], 404)
        self.assertEqual(get("/", "example.com")[0], 403)


class HTTPConnectionContext(HTTPConnection):
    def __init__(self, port):
        super().__init__("127.0.0.1", port, timeout=2)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


if __name__ == "__main__":
    unittest.main()
