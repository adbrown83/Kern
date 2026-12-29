"""Disposable manifest-aware static origin proof (not a production server).

The generated route/redirect map is private metadata beside the immutable
public tree. Bare file hosting cannot automatically emit actual 301/404
statuses. This loopback-only HTTP origin consumes one fixed active pointer
per request and serves just the manifest-declared files, redirects and
fallback. No Laravel, PHP, database, sessions or dynamic content access.
"""
import argparse
import hashlib
import http.client
import http.server
import json
import os
import pathlib
import re
import sys
import threading

parser = argparse.ArgumentParser(description="Loopback-only Kern manifest origin prototype")
parser.add_argument("root", type=pathlib.Path, help="trusted site release root, not public docroot")
parser.add_argument("--serve", type=int, metavar="PORT", help="serve continuously on 127.0.0.1 (0 = ephemeral port)")
args = parser.parse_args()
ROOT = args.root
MIMES = {".html": "text/html; charset=utf-8", ".png": "image/png",
         ".jpg": "image/jpeg", ".webp": "image/webp", ".css": "text/css; charset=utf-8", ".xml": "application/xml; charset=utf-8",
         ".txt": "text/plain; charset=utf-8"}


class ManifestOrigin(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.serve_artifact()

    def do_HEAD(self):
        self.serve_artifact(head=True)

    def serve_artifact(self, head=False):
        # Read the symlink once; the resolved immutable release is then fixed
        # for this request, even while another process replaces current.
        try:
            target = os.readlink(ROOT / "current")
            if not re.fullmatch(r"releases/[a-f0-9]{64}/public", target):
                raise ValueError("invalid active pointer")
            public = ROOT / target
            manifest = json.loads((public.parent / "manifest.json").read_text())
            if not all(key in manifest for key in ("routes", "redirects", "fallback", "asset_sha256", "artifact_sha256")):
                raise ValueError("not a complete full-site manifest")
        except (OSError, ValueError, TypeError):
            self.send_error(503, "No coherent active static release")
            return
        raw_target = self.requestline.split(" ")[1]
        route = raw_target.split("?", 1)[0]
        # This prototype intentionally rejects normalization/aliases rather
        # than decoding, trimming, redirecting or resolving filesystem paths.
        if not route.startswith("/") or route.startswith("//"):
            route = ""
        redirects = manifest["redirects"]
        if route in redirects:
            entry = redirects[route]
            assert entry["status"] == 301 and entry["location"] in manifest["routes"]
            self.send_response(301)
            self.send_header("Location", entry["location"])
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if route in manifest["routes"]:
            entry = manifest["routes"][route]
            status, artifact = entry["status"], entry["artifact"]
        elif route in ("/robots.txt", "/sitemap.xml") or route in manifest["asset_sha256"]:
            status, artifact = 200, route.lstrip("/")
        else:
            status, artifact = 404, manifest["fallback"]["artifact"]

        if not (re.fullmatch(r"(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(?:html|png|css|xml|txt)", artifact) or re.fullmatch(r"media/[a-f0-9]{64}/[a-f0-9]{64}\.(?:png|jpg|webp)", artifact)):
            self.send_error(503)
            return
        candidate = public / artifact
        if artifact not in manifest["artifact_sha256"] or candidate.is_symlink() or not candidate.is_file():
            self.send_error(503)
            return
        payload = candidate.read_bytes()
        # Test origin also checks every served artifact's immutable digest.
        if hashlib.sha256(payload).hexdigest() != manifest["artifact_sha256"][artifact]:
            self.send_error(503)
            return
        self.send_response(status)
        self.send_header("Content-Type", MIMES[candidate.suffix])
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head:
            self.wfile.write(payload)


server = http.server.ThreadingHTTPServer(("127.0.0.1", args.serve if args.serve is not None else 0), ManifestOrigin)
if args.serve is not None:
    print("SERVING=http://127.0.0.1:"+str(server.server_port), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    sys.exit(0)
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()


def fetch(path, method="GET"):
    connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
    try:
        # A bogus host demonstrates that canonical/SEO derives from frozen
        # site configuration, not the untrusted request Host header.
        connection.request(method, path, headers={"Host": "attacker.example"})
        response = connection.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        connection.close()


passed = 0
try:
    for path in ("/", "/about", "/services", "/services/web-design", "/staff",
                 "/staff/ada-example", "/news", "/news/launch", "/contact"):
        status, headers, page = fetch(path)
        assert status == 200 and headers["Content-Type"].startswith("text/html")
        assert b"https://kern.example.test" in page and b"attacker.example" not in page
        assert b'<nav aria-label="Primary">' in page
        assert headers["Cache-Control"] == "no-store"
        passed += 1
        print(f"PASS HTTP 200 route {path} canonical origin fixed")
    status, headers, payload = fetch("/old-services")
    assert status == 301 and headers["Location"] == "/services" and payload == b""
    passed += 1
    print("PASS genuine HTTP 301 with exact internal Location (not HTML redirect)")
    for path in ("/404", "/draft-only", "/missing", "/index.html", "/manifest.json",
                 "/services/web-design/", "//services", "/services/../about", "/%2e%2e/manifest.json",
                 "/assets/unknown.css", "/services/website-redesign"):
        status, headers, page = fetch(path)
        assert status == 404 and b"Page not found" in page and b"noindex,follow" in page
        passed += 1
        print(f"PASS HTTP 404 (safe fallback) {path}")
    status, headers, sitemap = fetch("/sitemap.xml")
    assert status == 200 and headers["Content-Type"].startswith("application/xml")
    assert b"https://kern.example.test/services/web-design" in sitemap and b"/404" not in sitemap
    assert b"/staff/noindex-sample" not in sitemap and b"/services/web-alias" not in sitemap
    passed += 1
    print("PASS HTTP sitemap includes only approved canonical/indexable routes")
    status, headers, robots = fetch("/robots.txt")
    assert status == 200 and headers["Content-Type"].startswith("text/plain")
    assert b"Sitemap: https://kern.example.test/sitemap.xml" in robots
    passed += 1
    print("PASS HTTP robots metadata")
    status, headers, image = fetch("/fixtures/kern-sample.png")
    assert status == 200 and headers["Content-Type"] == "image/png"
    assert hashlib.sha256(image).hexdigest() == "5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e"
    passed += 1
    print("PASS HTTP approved synthetic image MIME and digest")
    _, _, home = fetch("/")
    css_path = re.search(rb'href="(/assets/theme-[a-f0-9]{64}\.css)"', home)[1].decode()
    status, headers, css = fetch(css_path)
    assert status == 200 and headers["Content-Type"].startswith("text/css")
    assert hashlib.sha256(css).hexdigest() == css_path.split("theme-")[1].split(".css")[0]
    passed += 1
    print("PASS HTTP hashed trusted CSS MIME and digest")
    status, headers, no_body = fetch("/about", "HEAD")
    assert status == 200 and no_body == b"" and int(headers["Content-Length"]) > 0
    passed += 1
    print("PASS HEAD HTTP route status without body")
    print(f"RESULT {passed} HTTP checks passed")
finally:
    server.shutdown()
    server.server_close()
