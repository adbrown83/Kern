#!/usr/bin/env python3
"""Real HTTP API/session/CSRF fallback, no Chromium needed.
Not a browser UI test, publisher/race test, or production certification.
Requires an actual running, isolated seeded Laravel app at loopback.
"""
import hashlib, json, os, re, sys
from html.parser import HTMLParser
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urljoin, urlsplit, unquote
from urllib.request import build_opener, HTTPCookieProcessor, HTTPRedirectHandler, Request

ROOT = Path(__file__).parent / 'fixtures'
PASS = 0


def check(label, condition):
    global PASS
    if not condition: raise AssertionError(label)
    PASS += 1
    print('PASS', label, flush=True)


def origin(value):
    p = urlsplit(value)
    if p.scheme not in ('http','https') or p.hostname not in ('localhost','127.0.0.1','::1') or p.username or p.password or p.path not in ('','/') or p.query or p.fragment:
        raise ValueError('Only disposable HTTP(S) loopback origin is permitted')
    return f'{p.scheme}://{p.netloc}'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None


class CsrfHTML(HTMLParser):
    def __init__(self):
        super().__init__(); self.token = None
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if tag=='input' and a.get('name')=='_token' and a.get('value'): self.token=a['value']
        if tag=='meta' and a.get('name')=='csrf-token' and a.get('content'): self.token=a['content']


class Session:
    def __init__(self,base):
        self.base=base; self.cookies=CookieJar(); self.opener=build_opener(HTTPCookieProcessor(self.cookies),NoRedirect()); self.token=None
    def request(self,path,method='GET',body=None,*,csrf=None,form=False,html=False):
        url=urljoin(self.base+'/',path)
        p=urlsplit(url)
        if f'{p.scheme}://{p.netloc}' != self.base: raise ValueError('Refusing request outside local origin')
        headers={'Accept':'text/html' if html else 'application/json'}
        payload=None
        if body is not None:
            if form:
                headers['Content-Type']='application/x-www-form-urlencoded';payload=urlencode(body).encode()
            else:headers['Content-Type']='application/json';payload=json.dumps(body, ensure_ascii=False).encode()
        if csrf:headers.update(csrf)
        req=Request(url,data=payload,method=method,headers=headers)
        try:
            response=self.opener.open(req, timeout=15)
        except HTTPError as exc:response=exc
        with response:return response.status,response.headers,response.read()
    def extract(self,body):
        parser=CsrfHTML();parser.feed(body.decode('utf-8','replace'))
        if parser.token:return {'X-CSRF-TOKEN':parser.token}
        for cookie in self.cookies:
            if cookie.name=='XSRF-TOKEN':return {'X-XSRF-TOKEN':unquote(cookie.value)}
        raise AssertionError('No real session CSRF token')
    def load_login(self):
        status,headers,body=self.request('/login',html=True)
        check('login form served',status==200)
        self.token=self.extract(body)
        return self.token
    def login(self,email,password):
        token=self.load_login()
        if 'X-CSRF-TOKEN' not in token:raise AssertionError('Expected actual hidden form/meta CSRF token for login')
        status,headers,_=self.request('/login','POST',{'email':email,'password':password,'_token':token['X-CSRF-TOKEN']},form=True,html=True)
        check('valid seeded account login redirects',status in (302,303))
        location=headers.get('Location')
        if not location:raise AssertionError('Login redirect missing')
        status,_,body=self.request(location,html=True)
        check('authorized landing route served',status==200)
        self.token=self.extract(body)
        return self.token


def json_response(result, expected, label):
    status,headers,body=result
    check(label+f' HTTP {expected}',status==expected)
    check(label+' JSON MIME','application/json' in headers.get('Content-Type',''))
    obj=json.loads(body)
    if isinstance(obj,dict) and expected>=400:
        check(label+' no stack trace keys',not any(k in obj for k in ('trace','exception','file','line')))
    return obj


def sha(b):return hashlib.sha256(b).hexdigest()


def main():
    if os.getenv('GUARD_DISPOSABLE')!='1':raise ValueError('Refusing writes: set GUARD_DISPOSABLE=1 for fresh isolated seed only')
    base=origin(os.environ['GUARD_ADMIN_ORIGIN'])
    manifest=json.loads((ROOT/'manifest.json').read_text())
    canonical_bytes=(ROOT/manifest['canonical']['path']).read_bytes()
    check('real Gutenberg fixture digest',sha(canonical_bytes)==manifest['canonical']['sha256'])
    canonical=canonical_bytes.decode()
    page_id=os.getenv('GUARD_PAGE_UUID','11111111-1111-4111-8111-111111111111')
    assert re.fullmatch('[a-fA-F0-9-]{36}',page_id)
    api=f'/api/v1/pages/{page_id}'
    email=os.getenv('GUARD_EDITOR_EMAIL','editor@kern.test')
    password=os.environ['GUARD_EDITOR_PASSWORD']
    def data(base_id,body=canonical,version=1):return {'title':'Kern fixture','body':body,'contract_version':version,'base_revision_id':base_id}
    def read(s):
        rr=s.request(api);obj=json_response(rr,200,'authorized page read');
        check('draft response not cacheable','no-store' in rr[1].get('Cache-Control',''))
        assert obj['id']==page_id and obj['draft']['id'] and obj['draft']['contract_version']==1 and 'latest_publication' in obj
        return obj
    def save(s,body,token):return s.request(api+'/revisions','POST',body,csrf=token)
    anon=Session(base)
    status,_,_=anon.request(api);check('anonymous draft read denied',status in (401,403))
    token=anon.load_login();status,_,_=save(anon,data('ffffffff-ffff-4fff-8fff-ffffffffffff'),token);check('anonymous with valid CSRF still denied save',status in (401,403))
    admin=Session(base);token=admin.login(email,password)
    before=read(admin);check('contributor role not publisher',before['capabilities']['can_edit'] is True and before['capabilities']['can_publish'] is False)
    for wrong_token in (None,{'X-CSRF-TOKEN':'guard-inert-invalid'}):
        status,_,_=save(admin,data(before['draft']['id']),wrong_token);check('missing/invalid CSRF denied',status in (403,419))
    check('CSRF rejection leaves draft',read(admin)['draft']==before['draft'])
    new=json_response(save(admin,data(before['draft']['id']),token),201,'canonical revision save')
    check('new revision identity, exact bytes, prior published pointer unchanged',new['draft']['id']!=before['draft']['id'] and new['draft']['body']==canonical and new['published_revision_id']==before['published_revision_id'])
    json_response(save(admin,data(before['draft']['id']),token),409,'stale base rejected');check('stale rejection leaves draft',read(admin)['draft']==new['draft'])
    fresh=Session(base);fresh.login(email,password);check('fresh session exact canonical round trip',read(fresh)['draft']==new['draft'])
    cases=[]
    for fixture in manifest['reject']:
        content=(ROOT/fixture['path']).read_bytes();assert sha(content)==fixture['sha256'];cases.append((fixture['id'],content.decode(),1))
    cases.extend([('unsupported-contract',canonical,9999),('body-not-string',{},1)])
    for case,body,version in cases:
        bad=json_response(save(admin,data(new['draft']['id'],body,version),token),422,'reject '+case)
        check('actionable input error',bool(bad.get('message') or bad.get('errors') or bad.get('error')))
        state=read(admin);check(case+' no pointer change',state['draft']==new['draft'] and state['published_revision_id']==before['published_revision_id'])
    print('UNVERIFIED browser UI, actual publisher, race/failure recovery, historical DB row inspection, static outage. This fallback proves only executed HTTP assertions.')
    print(f'Guard HTTP core: {PASS} assertions passed')

if __name__=='__main__':
    try: main()
    except Exception as exc:
        print('GUARD NOT PASSED:',str(exc),file=sys.stderr);sys.exit(1)
