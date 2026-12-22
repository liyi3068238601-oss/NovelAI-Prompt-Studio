"""Loopback-only read-only HTTP adapter for the local prompt workbench."""
import argparse
import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qsl

from dictionary import ROOT

ASSETS = ROOT / "studio"
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml"}
APP_ID = "novelai-local-prompt-studio-v2"
HOST = "127.0.0.1"
ENDPOINTS = {"suggest", "topics", "tags", "combos", "detail", "related", "pools", "labels", "identities"}
SLOTS = threading.BoundedSemaphore(8)

class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # Queries may contain personal prompts.

    def send(self, data, mime="application/json", status=200):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime+"; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; "
                         "style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; "
                         "base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        try:
            self.serve()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass
        except Exception as exc:
            if sys.stderr:
                print(type(exc).__name__, str(exc)[:150], file=sys.stderr)
            try:
                self.send({"error":"本地词库读取失败，请检查数据文件。"},status=500)
            except OSError:
                pass

    def serve(self):
        host = "%s:%d" % self.server.server_address
        req = urlsplit(self.path)
        landing = req.path in ("/","/index.html","/library") and self.headers.get("Sec-Fetch-Mode")=="navigate"
        if (self.headers.get("Host") != host or self.headers.get("Origin","http://"+host)!="http://"+host
                or not landing and self.headers.get("Sec-Fetch-Site") not in (None, "none","same-origin")):
            return self.send({},status=403)
        if len(self.path)>8192:
            return self.send({"error":"查询过长"},status=414)
        self.server.last = time.monotonic()
        if req.path=="/api/health":
            return self.send({"app":APP_ID,"identities":True})
        if req.path.startswith("/api/") and req.path[5:] in ENDPOINTS:
            from studio_queries import handle
            params = dict(parse_qsl(req.query,keep_blank_values=True))
            if any(len(str(v))>400 for v in params.values()):
                return self.send({"error":"请缩短关键词。"},status=400)
            try:
                with SLOTS:
                    result = handle(req.path,params)
            except ValueError as exc:
                if req.path == "/api/pools":
                    return self.send({"error":str(exc)},status=400)
                return self.send({"error":"请检查检索条件"},status=400)
            return self.send(result)
        name = "index.html" if req.path in ("/","/library") else req.path[1:]
        if not name or not name.replace(".","").replace("-","").isalnum():
            return self.send({},status=404)
        path = ASSETS/name
        if path.suffix not in TYPES or not path.is_file():
            return self.send({},status=404)
        self.send(path.read_bytes(),TYPES[path.suffix])


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--no-browser",action="store_true")
    parser.add_argument("--port",type=int,default=18749)
    opts=parser.parse_args()
    import studio_queries
    url=f"http://{HOST}:{opts.port}/"
    try:
        server=Server((HOST,opts.port), Handler)
    except OSError:
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url+"api/health",timeout=2) as response:
            if json.load(response).get("app")!=APP_ID:
                raise RuntimeError("端口被占用或仍在运行旧版工作台，请关闭旧服务后重试。")
        if not opts.no_browser:
            webbrowser.open(url)
        return
    with server:
        server.last = time.monotonic()
        server.timeout=3
        if sys.stdout:
            print(url,flush=True)
        if not opts.no_browser:
            webbrowser.open(url)
        while time.monotonic()-server.last < 30*60:
            server.handle_request()


if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        if os.name=="nt" and not sys.stderr:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, "无法启动本地工作台\n"+str(exc), "提示词工作台", 16)
        else:
            raise
