"""Loopback-only static delivery verification. Pass PUBLIC_DOCROOT from run.php."""
import functools
import hashlib
import http.server
import pathlib
import re
import sys
import threading
import urllib.error
import urllib.request

root = pathlib.Path(sys.argv[1])
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
url = "http://127.0.0.1:" + str(server.server_port)


def get(path):
    with urllib.request.urlopen(url + path, timeout=5) as res:
        return res.status, res.headers.get_content_type(), res.read()


try:
    status, mime, page = get("/")
    assert status == 200 and mime == "text/html" and b"Newer active title" in page
    assert page == (root / "index.html").read_bytes()
    print("PASS static HTTP page, SHA256=" + hashlib.sha256(page).hexdigest())
    status, mime, image = get("/fixtures/kern-sample.png")
    assert status == 200 and mime == "image/png"
    assert hashlib.sha256(image).hexdigest() == "5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e"
    print("PASS static HTTP synthetic PNG, correct MIME/digest")
    css_path = re.search(rb'href="(/assets/theme-[0-9a-f]{64}\.css)"', page)[1].decode()
    status, mime, css = get(css_path)
    assert status == 200 and mime == "text/css"
    assert css == (root / css_path.lstrip("/")).read_bytes()
    print("PASS static HTTP content-hashed CSS, correct MIME")
    try:
        get("/manifest.json")
        raise AssertionError("Manifest exposed!")
    except urllib.error.HTTPError as ex:
        assert ex.code == 404
    print("PASS release manifest not in public root (HTTP 404)")
finally:
    server.shutdown()
    server.server_close()
