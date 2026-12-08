"""Reproduce the Selenium Safari shutdown warning on a loopback HTTP server."""

import gc
import threading
import warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from selenium.webdriver.safari.service import Service


class SafariDriverHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_error(404)

    def log_message(self, *_):
        pass


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), SafariDriverHandler) as server:
        server_thread = threading.Thread(target=server.serve_forever)
        server_thread.start()
        try:
            with warnings.catch_warnings(record=True) as captured:
                warnings.simplefilter("always", ResourceWarning)
                Service(port=server.server_port).send_remote_shutdown_command()
                gc.collect()
            for warning in captured:
                print(warning.category.__name__, warning.message)
        finally:
            server.shutdown()
            server_thread.join()


if __name__ == "__main__":
    main()
