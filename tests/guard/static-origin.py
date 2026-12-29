#!/usr/bin/env python3
"""Probe a disposable Press release through actual loopback static HTTP.
No Laravel/PHP worker or database connection is required by this server.
Never accepts arbitrary directories: validate current release layout first.
"""
import argparse, json
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from urllib.request import urlopen
from urllib.error import HTTPError
from functools import partial
from hashlib import sha256

p=argparse.ArgumentParser();p.add_argument('docroot',type=Path,help='Local disposable Press release current symlink');a=p.parse_args()
root=a.docroot
assert root.name=='current' and root.is_symlink(),'Expected dedicated Press current symlink'
resolved=root.resolve()
assert resolved.name=='public' and resolved.parent.parent.name=='releases' and resolved.parent.parent.parent==root.parent.resolve(),'Unrecognized release structure'
manifest=json.loads((resolved.parent/'manifest.json').read_text())
assert resolved.parent.name==manifest['release_id']
fixture=json.loads((Path(__file__).parent/'fixtures/manifest.json').read_text())
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
thread=Thread(target=server.serve_forever,daemon=True);thread.start()
url='http://127.0.0.1:'+str(server.server_port)
try:
    for request_path,expected,mime in [('/',manifest['html_sha256'],'text/html'),(fixture['asset']['public_url'],fixture['asset']['sha256'],'image/png')]:
        with urlopen(url+request_path,timeout=5) as r:
            body=r.read();assert r.status==200;assert mime in r.headers['Content-Type'];assert sha256(body).hexdigest()==expected
            print('PASS static HTTP exact manifest digest and MIME:',request_path)
    for request_path in ['/manifest.json','/api/v1/pages/11111111-1111-4111-8111-111111111111']:
        try:urlopen(url+request_path,timeout=5);raise AssertionError('Public access unexpected: '+request_path)
        except HTTPError as e:assert e.code==404;print('PASS private/admin path absent from public origin:',request_path)
    print('PASS actual loopback static artifact delivery (not integrated PostgreSQL outage test)')
finally:server.shutdown();server.server_close();thread.join(timeout=3)
