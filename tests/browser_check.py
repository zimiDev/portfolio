"""Run the real Chrome viewport smoke test against the local static portfolio."""

import functools
import http.server
import shutil
import subprocess
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    chrome = next(
        (path for name in ("google-chrome", "google-chrome-stable", "chromium")
         if (path := shutil.which(name))),
        None,
    )
    if not chrome:
        raise RuntimeError("Chrome is unavailable")
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is unavailable")
    handler = functools.partial(Quiet, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            subprocess.run(
                [node, str(ROOT / "tests/browser_check.mjs"),
                 chrome, f"http://127.0.0.1:{server.server_port}/index.html"],
                timeout=240,
                check=True,
            )
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
