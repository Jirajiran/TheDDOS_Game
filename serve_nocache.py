"""Local static server with Cache-Control: no-store (avoids stale ES modules)."""
import os
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Always serve this script's own directory (the project root), no matter
# which folder the server was launched from — otherwise /css, /js etc.
# resolve against the wrong CWD and the browser gets 403/404 for every asset.
PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(PROJECT_DIR)

HOST = "127.0.0.1"
PORT = 8080
URL = f"http://{HOST}:{PORT}/"


class NoCacheHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **getattr(SimpleHTTPRequestHandler, "extensions_map", {}),
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".wasm": "application/wasm",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        # Keep default logging for SeeLog debugging.
        super().log_message(fmt, *args)


if __name__ == "__main__":
    try:
        server = ThreadingHTTPServer((HOST, PORT), NoCacheHandler)
    except OSError as exc:
        print(f"[ERROR] Cannot bind {URL} — {exc}")
        print("Another process is using this port. Close the old play-local window or rerun play-local.bat.")
        raise SystemExit(1) from exc
    print(f"TheDDOS no-cache HTTP on {URL} (serving {PROJECT_DIR})")
    print("Ctrl+C to stop.")
    if not webbrowser.open(URL, new=2):
        print(f"[WARN] Could not open a browser automatically. Open {URL} manually.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
