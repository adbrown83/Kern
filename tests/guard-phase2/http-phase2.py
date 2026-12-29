#!/usr/bin/env python3
"""Guard Phase 2A: actual HTTP, local seeded PostgreSQL/Laravel and static origin.
Run in same local process/network namespace as owned disposable servers. This
uses real cookies/CSRF, no app fixtures via mock APIs, no external requests.
The actual Gutenberg UI, DB historical-row constraints, renderer races, fault
injection and outage require separate recorded evidence.
"""
import hashlib,json,os,re,sys,time,uuid
from functools import partial
from html.parser import HTMLParser
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin,urlsplit,urlencode,unquote
from urllib.request import build_opener,HTTPCookieProcessor,HTTPRedirectHandler,Request
from xml.etree import ElementTree as ET

HERE=Path(__file__).parent
FIX=HERE/'fixtures'
DEMO=json.loads((FIX/'demo-routes.json').read_text())
V2=json.loads((FIX/'expanded/manifest.json').read_text())
V1ROOT=HERE.parent/'guard'/'fixtures'
V1=json.loads((V1ROOT/'manifest.json').read_text())
PASS=0; GAP=0


def check(label,cond):
    global PASS
    if not cond: raise AssertionError(label)
    PASS+=1;print('PASS '+label,flush=True)


def gap(label):
    global GAP
    GAP+=1;print('UNVERIFIED '+label,flush=True)


def origin(value):
    p=urlsplit(value)
    if p.scheme not in ('http','https') or p.hostname not in ('localhost','127.0.0.1','::1') or p.username or p.password or p.path not in ('','/') or p.query or p.fragment:raise ValueError('Only disposable HTTP(S) loopback origins are permitted')
    return f'{p.scheme}://{p.netloc}'


def digest(data):return hashlib.sha256(data).hexdigest()

def fixture(root,record):
    data=(root/record['path']).read_bytes();assert digest(data)==record['sha256'], 'Corpus hash mismatch';return data.decode('utf-8')


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None


class HTML(HTMLParser):
    def __init__(self):
        super().__init__();self.token=None;self.canon=[];self.robots=[];self.description=[];self.links=[];self.nav_links=[];self.nav=0;self.title=[];self.title_open=False;self.h1=0;self.main=0
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='input' and a.get('name')=='_token' and a.get('value'):self.token=a['value']
        if tag=='meta' and a.get('name')=='csrf-token' and a.get('content'):self.token=a['content']
        if tag=='link' and 'canonical' in a.get('rel','').split():self.canon.append(a.get('href'))
        if tag=='meta' and a.get('name','').lower()=='robots':self.robots.append(a.get('content',''))
        if tag=='meta' and a.get('name','').lower()=='description':self.description.append(a.get('content'))
        if tag=='nav':self.nav+=1
        if tag=='a' and a.get('href'):
            self.links.append(a['href']);self.nav_links += [a['href']] if self.nav else []
        if tag=='title':self.title_open=True
        if tag=='main':self.main+=1
        if tag=='h1':self.h1+=1
    def handle_endtag(self,tag):
        if tag=='nav':self.nav=max(0,self.nav-1)
        if tag=='title':self.title_open=False
    def handle_data(self,data):
        if self.title_open:self.title.append(data)


class Session:
    def __init__(self,base):self.base=base;self.jar=CookieJar();self.opener=build_opener(HTTPCookieProcessor(self.jar),NoRedirect());self.csrf=None
    def request(self,path,method='GET',body=None,*,csrf=None,form=False,html=False):
        u=urljoin(self.base+'/',path)
        p=urlsplit(u)
        if f'{p.scheme}://{p.netloc}'!=self.base:raise ValueError('Refusing request outside isolated origin')
        h={'Accept':'text/html' if html else 'application/json'}; payload=None
        if body is not None:
            h['Content-Type']='application/x-www-form-urlencoded' if form else 'application/json'
            payload=(urlencode(body) if form else json.dumps(body,ensure_ascii=False,separators=(',',':'))).encode()
        if csrf:h.update(csrf)
        req=Request(u,data=payload,method=method,headers=h)
        try:r=self.opener.open(req,timeout=30)
        except HTTPError as e:r=e
        with r:return r.status,r.headers,r.read()
    def token(self,body):
        p=HTML();p.feed(body.decode('utf-8','replace'))
        if p.token:return {'X-CSRF-TOKEN':p.token}
        for cookie in self.jar:
            if cookie.name=='XSRF-TOKEN':return {'X-XSRF-TOKEN':unquote(cookie.value)}
        raise AssertionError('Missing session CSRF token')
    def login_form(self):
        st,_,body=self.request('/login',html=True);check('disposable real login form',st==200);self.csrf=self.token(body);return self.csrf
    def login(self,email,password,allow_denied_landing=False):
        token=self.login_form();check('actual login CSRF hidden/meta token','X-CSRF-TOKEN' in token)
        st,h,_=self.request('/login','POST',{'email':email,'password':password,'_token':token['X-CSRF-TOKEN']},form=True,html=True)
        check('real local seeded login success',st in (302,303));loc=h.get('Location');assert loc
        st,_,body=self.request(loc,html=True);check('authenticated landing route',st==200 or (allow_denied_landing and st in (403,404)));self.csrf=self.token(body)
        return self
    def post(self,path,data,token=True):return self.request(path,'POST',data,csrf=self.csrf if token is True else token)


def status(result,expected,label):
    allowed=expected if isinstance(expected,tuple) else (expected,)
    check(f'{label} HTTP {result[0]} expected {allowed}',result[0] in allowed)
    return result


def result_json(result,expected,label,*,no_debug=True):
    _,h,b=status(result,expected,label);check('JSON response MIME','application/json' in h.get('Content-Type',''))
    obj=json.loads(b)
    if result[0]>=400 and no_debug and isinstance(obj,dict):check(label+' no debug trace',not set(obj)&{'trace','exception','file','line'})
    return obj


def read(s,item):
    res=s.request('/api/v1/content/'+item);obj=result_json(res,200,'authorized item detail');check('item draft no-store','no-store' in res[1].get('Cache-Control',''));return obj


def items(s):
    res=s.request('/api/v1/content');obj=result_json(res,200,'authorized content list');check('content list no-store','no-store' in res[1].get('Cache-Control',''));return obj['items']


def payload(current,*,path=None,body=None,title=None,fields=None,seo=None):
    result={'title':title if title is not None else current['title'],'path':path if path is not None else current['path'],'fields':fields if fields is not None else current['fields'],'body':body if body is not None else current['draft']['body'],'contract_version':current['draft']['contract_version'],'base_revision_id':current['draft']['id']}
    if seo is not None:result['seo']=seo
    elif 'seo' in current:result['seo']=current['seo']
    return result


def create(s,spec,body,seo=None,version=1):
    data={'type':spec['type'],'title':spec['title'],'path':spec['path'],'fields':spec['fields'],'body':body,'contract_version':version}
    if seo is not None:data['seo']=seo
    return s.post('/api/v1/content',data)


def revise(s,current,**kw):return s.post('/api/v1/content/'+current['id']+'/revisions',payload(current,**kw))

def selection(items_list):return [{'id':x['id'],'revision_id':x['draft']['id']} for x in items_list]

def publication_input(chosen,archives=None,request_id=None):return {'request_id':request_id or str(uuid.uuid4()),'selection':selection(chosen),'archive_ids':archives or []}

def publish(s,data,expected=(200,201,202)):
    start=time.perf_counter();res=s.post('/api/v1/site/publications',data);obj=result_json(res,expected,'site publication request')
    if res[0]>=400:return obj,None
    for _ in range(50):
        if obj['status']!='pending':break
        time.sleep(.2);obj=result_json(s.request('/api/v1/site/publications/'+data['request_id']),200,'publication status')
    check('exact publication request identity',obj['request_id']==data['request_id'])
    check('site publication actually activated',obj['status']=='published' and bool(obj.get('release_id')) and obj['active_release_id']==obj['release_id'])
    return obj,round((time.perf_counter()-start)*1000,1)


def page_response(visitor,path,expected_status,canonical_origin=None,indexable=True):
    ret=visitor.request(path,html=True);_,h,raw=status(ret,expected_status,'public route '+path)
    check('public HTML MIME '+path,'text/html' in h.get('Content-Type',''))
    p=HTML();p.feed(raw.decode('utf-8','replace'))
    check('no public Gutenberg block comments '+path,b'<!-- wp:' not in raw)
    if canonical_origin and indexable:
        check('exact configured canonical URL '+path,p.canon==[canonical_origin+path])
        check('indexable route has no noindex '+path,all('noindex' not in x.lower() for x in p.robots))
    if expected_status==404:check('custom 404 not indexable',any('noindex' in x.lower() for x in p.robots) or not p.canon)
    return raw,p


def sitemap(visitor,expected_paths,canonical_origin):
    _,h,raw=status(visitor.request('/sitemap.xml'),200,'public sitemap')
    check('sitemap XML MIME','xml' in h.get('Content-Type',''))
    root=ET.fromstring(raw);urls=[e.text for e in root.iter() if str(e.tag).endswith('}loc') or e.tag=='loc']
    expected={canonical_origin+p for p in expected_paths}
    check('sitemap exactly active indexable canonical routes',set(urls)==expected and len(urls)==len(expected))
    return digest(raw)


def snapshot(visitor,paths):
    return {p:digest(status(visitor.request(p,html=True),200,'snapshot active '+p)[2]) for p in paths}


def redirect(visitor,src,dst,canonical_origin):
    _,h,_=status(visitor.request(src,html=True),301,'single-hop old path '+src)
    loc=h.get('Location');check('exact safe local or canonical redirect destination',bool(loc) and (loc==dst or loc==visitor.base+dst or loc==canonical_origin+dst))
    # Request the corresponding local test path, never contact canonical host.
    status(visitor.request(dst,html=True),200,'one-hop redirect destination '+dst)


def no_leak(raw,markers):
    return all(m.encode() not in raw for m in markers)


def main():
    if os.getenv('GUARD_DISPOSABLE')!='1':raise ValueError('Refusing mutation: require GUARD_DISPOSABLE=1 for fresh synthetic seed only')
    admin=origin(os.environ['GUARD_ADMIN_ORIGIN']);pub=origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=pub,'Separate static origin required'
    canonical_origin=os.getenv('GUARD_CANONICAL_ORIGIN',DEMO['site_origin']).rstrip('/')
    cp=urlsplit(canonical_origin);assert cp.scheme=='https' and cp.hostname and (cp.hostname.endswith('.test') or cp.hostname.endswith('.example')) and not cp.path and not cp.query and not cp.fragment
    editor_email=os.getenv('GUARD_EDITOR_EMAIL','editor@kern.test');editor_pw=os.environ['GUARD_EDITOR_PASSWORD'];publisher_pw=os.environ['GUARD_PUBLISHER_PASSWORD'];publisher_email=os.getenv('GUARD_PUBLISHER_EMAIL','publisher@kern.test')
    viewer_email=os.getenv('GUARD_DENIED_EMAIL','viewer@kern.test');viewer_pw=os.getenv('GUARD_DENIED_PASSWORD')
    assert editor_pw!=publisher_pw
    visitor=Session(pub);anon=Session(admin);editor=Session(admin);publisher=Session(admin)
    v1=fixture(V1ROOT,V1['canonical']);expanded=fixture(FIX/'expanded',V2['positive'][0])
    status(anon.request('/api/v1/content'),(401,403),'anonymous list denied');token=anon.login_form()
    status(anon.post('/api/v1/content',{'type':'page','title':'Guard denied','path':'/guard-denied','fields':{},'body':v1,'contract_version':1}), (401,403),'anonymous with real own CSRF cannot create')
    editor.login(editor_email,editor_pw);publisher.login(publisher_email,publisher_pw)
    if viewer_pw:
        viewer=Session(admin).login(viewer_email,viewer_pw,allow_denied_landing=True);status(viewer.request('/api/v1/content'),(403,404),'authenticated viewer cannot list private content');status(create(viewer,DEMO['editor_created'],expanded),(403,404),'viewer cannot create typed content')
    else:viewer=None;gap('authenticated viewer tests require runtime dummy viewer password')
    types=result_json(editor.request('/api/v1/content-types'),200,'developer-defined type schema');serialized=json.dumps(types)
    check('four type schemas described',all('"'+t+'"' in serialized for t in ('page','service','staff','article')))
    first=items(editor);by_path={x['path']:x for x in first}
    required=[x['path'] for x in DEMO['release_items']];active_paths=[x['path'] for x in DEMO['release_items'] if x['indexable']]
    omitted=[x['path'] for x in DEMO['excluded_drafts']]
    check('fresh seeded intended paths and omitted private drafts',all(p in by_path for p in required+omitted))
    check('fixture path uniqueness',len(by_path)==len(first))
    check('seeded typed items correct',all(by_path[x['path']]['type']==x['type'] for x in DEMO['release_items']))
    check('fresh demo draft pointers not published',all(by_path[p].get('published_revision_id') is None for p in required+omitted))
    selected=[read(editor,by_path[p]['id']) for p in required]
    check('draft selections exact immutable revision IDs',all(x['draft']['id']==by_path[x['path']]['draft_revision_id'] for x in selected))
    check('contributor can edit not publish',all(x['capabilities']['can_edit'] and not x['capabilities']['can_publish'] for x in selected))
    if viewer:
        probe=selected[0];status(viewer.request('/api/v1/content/'+probe['id']),(403,404),'viewer denied private item');status(viewer.post('/api/v1/content/'+probe['id']+'/revisions',payload(probe)),(403,404),'viewer denied revision mutation')
    invalid=publication_input(selected[:-1]);status(publisher.post('/api/v1/site/publications',invalid),(409,422),'cannot publish incomplete initial site without required fallback')
    denied=publication_input(selected);status(editor.post('/api/v1/site/publications',denied),403,'contributor cannot publish site')
    if viewer:status(viewer.post('/api/v1/site/publications',denied),403,'viewer cannot publish site')
    forged=publication_input(selected);forged['selection'][0]['revision_id']=selected[1]['draft']['id'];status(publisher.post('/api/v1/site/publications',forged),(409,422),'foreign-item revision cannot enter site snapshot')
    duplicate=publication_input(selected);duplicate['selection'].append(dict(duplicate['selection'][0]));status(publisher.post('/api/v1/site/publications',duplicate),(409,422),'duplicate item snapshot rejected')
    # True application CSRF on new write endpoint.
    prototype={'type':'service','title':'Guard never written','path':'/services/guard-csrf','fields':{'summary':'Synthetic denied write'},'body':v1,'contract_version':1}
    status(editor.post('/api/v1/content',prototype,token=None),(403,419),'missing CSRF denied create');status(editor.post('/api/v1/content',prototype,token={'X-CSRF-TOKEN':'guard-inert-wrong'}),(403,419),'wrong CSRF denied create')
    check('failed authorization/CSRF no extra content',len(items(editor))==len(first))
    # Typed validation + path validation before valid new content.
    bad=[]
    for path_ in DEMO['negative_paths']+['/services/field-testing','/']:
        bad.append(('invalid/colliding path '+path_,{**prototype,'path':path_}))
    bad += [('unknown content type',{**prototype,'path':'/guard-bad-type','type':'guard-unknown'}),('invalid field type',{**prototype,'path':'/services/guard-bad-field','fields':{'summary':123}}),('unknown field',{**prototype,'path':'/services/guard-bad-field','fields':{'summary':'Synthetic','unknown':'x'}}),('external canonical override',{**prototype,'path':'/services/guard-bad-seo','seo':{'canonical_path':'https://example.invalid/no-fetch'}})]
    for label,data in bad:status(editor.post('/api/v1/content',data),(409,422),label)
    check('invalid create inputs leave item count unchanged',len(items(editor))==len(first))
    seo={'title':'Guard synthetic service SEO','description':'Synthetic descriptive metadata for acceptance.','noindex':False}
    created=result_json(create(editor,DEMO['editor_created'],expanded,seo),201,'editor creates new typed service with expanded actual fixture')
    check('typed created service exact body/path/summary persisted',created['type']=='service' and created['path']==DEMO['editor_created']['path'] and created['fields']==DEMO['editor_created']['fields'] and created['draft']['body']==expanded and created.get('published_revision_id') is None)
    staff=result_json(create(editor,DEMO['staff_created'],v1),201,'editor creates new typed staff')
    check('typed staff role persists',staff['fields']==DEMO['staff_created']['fields'] and staff.get('published_revision_id') is None)
    # Actual canonical positive variants are roundtripped through real save API.
    for entry in V2['positive'][1:]:
        saved_body=fixture(FIX/'expanded',entry);before=created;created=result_json(revise(editor,before,body=saved_body),201,'actual serialization positive '+entry['path']);check('positive exact persisted body/new revision',created['draft']['body']==saved_body and created['draft']['id']!=before['draft']['id'])
    # Restore expanded fixture, then test wrong base, all inert rejects.
    before=created;created=result_json(revise(editor,before,body=expanded),201,'restore exact expanded fixture');status(revise(editor,before,body=v1),409,'stale base denied');check('stale base leaves current UUID',read(editor,created['id'])['draft']['id']==created['draft']['id'])
    rejection_cases=[(FIX/'expanded',x) for x in V2['reject']]+[(V1ROOT,x) for x in V1['reject']]
    for fixture_root,record in rejection_cases:
        body=fixture(fixture_root,record);response=revise(editor,created,body=body);obj=result_json(response,422,'reject '+record['id']);check('actionable reject '+record['id'],bool(obj.get('message') or obj.get('error') or obj.get('errors')))
        current=read(editor,created['id']);check('rejection leaves draft and live pointers '+record['id'],current['draft']==created['draft'] and current.get('published_revision_id') is None)
    # Explicit safe-noncanonical concern: backend may reject or preserve. Browser
    # must show actual safe recovery in independent UI test if accepted; don't
    # publish this variant or falsely declare parity.
    recovery=fixture(FIX/'expanded',V2['canonical_recovery']);response=revise(editor,created,body=recovery);status(response,(201,422),'safe noncanonical whitespace policy')
    if response[0]==201:
        newer=result_json(response,201,'noncanonical original preserved');check('noncanonical bytes not silently normalized',newer['draft']['body']==recovery);gap('noncanonical input accepted; prove deliberate user-visible safe recovery in actual editor separately')
        created=result_json(revise(editor,newer,body=expanded),201,'restore original canonical for intended publish')
    else:check('noncanonical rejection preserves prior draft pointer',read(editor,created['id'])['draft']['id']==created['draft']['id'])
    fresh=Session(admin).login(editor_email,editor_pw);check('fresh session exact expanded stored markup',read(fresh,created['id'])['draft']['body']==expanded)
    # First publish exact intended demo items ONLY, not newly created or private.
    first_input=publication_input(selected);first_live,initial_ms=publish(publisher,first_input)
    check('initial selection result exact frozen IDs',all(first_live['published_revisions'].get(x['id'])==x['draft']['id'] for x in selected))
    check('private and newly created draft IDs not published',all(by_path[p]['id'] not in first_live['published_revisions'] for p in omitted) and created['id'] not in first_live['published_revisions'] and staff['id'] not in first_live['published_revisions'])
    replay,_=publish(publisher,first_input);check('same publication request replay same release',replay['release_id']==first_live['release_id'])
    conflict={**first_input,'selection':selection([created])};status(publisher.post('/api/v1/site/publications',conflict),409,'same request ID cannot change frozen selection')
    parsed={};all_public=[]
    for path_ in active_paths:
        raw,p=page_response(visitor,path_,200,canonical_origin);parsed[path_]=p;all_public.append(raw)
    fallback,_=page_response(visitor,'/404',404);missing,_=page_response(visitor,'/unknown/guard-missing',404);check('real missing path uses same custom 404 bytes',fallback==missing)
    for path_ in omitted+[created['path'],staff['path']]:status(visitor.request(path_,html=True),404,'private/unselected exact path 404 '+path_)
    check('private article path absent from all public HTML',all(no_leak(raw,omitted) for raw in all_public))
    check('staff fixture reachable via directory','/staff/sample-person' in parsed['/staff'].links)
    check('news fixture reachable via archive','/news/first-announcement' in parsed['/news'].links)
    check('service details reachable via services directory',all(p in parsed['/services'].links for p in ('/services/field-testing','/services/equipment','/services/training')))
    sitemap(visitor,active_paths,canonical_origin);initial_hash=snapshot(visitor,active_paths+['/sitemap.xml','/fixtures/kern-sample.png'])
    for path_ in ('/manifest.json','/api/v1/content','/admin','/login'):status(visitor.request(path_,html=True),404,'protected route absent at static origin '+path_)
    _,h,im=status(visitor.request('/fixtures/kern-sample.png'),200,'synthetic approved image');check('exact public image digest and MIME',digest(im)==V1['asset']['sha256'] and 'image/png' in h.get('Content-Type',''))
    # Publish only new service/staff; unchanged prior active IDs preserved.
    second_input=publication_input([created,staff]);second,second_ms=publish(publisher,second_input);check('prior active items preserved, only chosen new revisions included',all(second['published_revisions'].get(x['id'])==x['draft']['id'] for x in selected+[created,staff]))
    active_paths += [created['path'],staff['path']]
    service_raw,service_html=page_response(visitor,created['path'],200,canonical_origin);check('expanded public semantics and metadata',all(tag in service_raw for tag in (b'<ul',b'<ol',b'<blockquote',b'<cite',b'wp-block-buttons',b'wp-block-columns',b'wp-block-spacer')) and seo['title'] in ''.join(service_html.title) and service_html.description==[seo['description']])
    page_response(visitor,staff['path'],200,canonical_origin);sitemap(visitor,active_paths,canonical_origin)
    # Actual SEO revision flow: noindex and canonical overrides affect sitemap
    # only on approved publish. Restore a simple self-canonical service after.
    without_service=[p for p in active_paths if p!=created['path']]
    noindex_draft=result_json(revise(editor,created,seo={**seo,'noindex':True}),201,'save noindex SEO revision');check('noindex edit alone not live',noindex_draft['published_revision_id']==created['draft']['id']);sitemap(visitor,active_paths,canonical_origin)
    noindex_state,_=publish(publisher,publication_input([noindex_draft]));noindex_raw,noindex_html=page_response(visitor,created['path'],200,indexable=False);check('published noindex directive and canonical self URL',any('noindex' in x.lower() for x in noindex_html.robots) and noindex_html.canon==[canonical_origin+created['path']]);sitemap(visitor,without_service,canonical_origin)
    canonical_draft=result_json(revise(editor,noindex_draft,seo={**seo,'canonical_path':'/services'}),201,'save canonical override to active terminal local route');canonical_state,_=publish(publisher,publication_input([canonical_draft]));alias_raw,alias_html=page_response(visitor,created['path'],200,indexable=False);check('canonical alias remains 200, exact approved terminal canonical URL, not noindex',alias_html.canon==[canonical_origin+'/services'] and all('noindex' not in x.lower() for x in alias_html.robots));sitemap(visitor,without_service,canonical_origin)
    unknown=revise(editor,canonical_draft,seo={**seo,'canonical_path':'/guard-nonexistent-canonical'});status(unknown,(201,422),'nonexistent canonical target policy');
    if unknown[0]==201:
        unknown_draft=result_json(unknown,201,'unresolved canonical draft');old_alias_hash=digest(alias_raw);status(publisher.post('/api/v1/site/publications',publication_input([unknown_draft])),(409,422),'publication rejects nonexistent canonical target');check('failed canonical publish preserves active alias HTML',digest(status(visitor.request(created['path'],html=True),200,'prior canonical alias remains')[2])==old_alias_hash);canonical_draft=unknown_draft
    created=result_json(revise(editor,canonical_draft,seo=seo),201,'restore self canonical and indexable SEO draft');restore_state,_=publish(publisher,publication_input([created]));page_response(visitor,created['path'],200,canonical_origin);sitemap(visitor,active_paths,canonical_origin)
    baseline_hash=snapshot(visitor,active_paths+['/sitemap.xml','/fixtures/kern-sample.png'])
    # Valid serialized button route syntax, but target absent from selected live
    # snapshot. This exercises build/planner failure rather than only malformed API.
    dangling=expanded.replace('href="/services"','href="/services/guard-missing-link"',1)
    bad_link_response=revise(editor,created,body=dangling);status(bad_link_response,(201,422),'dangling link may be saved only as unresolved draft');
    if bad_link_response[0]==201:
        bad_link=result_json(bad_link_response,201,'unresolved button draft saved');failed_link_req=publication_input([bad_link]);failed_link=result_json(publisher.post('/api/v1/site/publications',failed_link_req),(409,422),'publisher cannot activate unresolved button target');
        check('unresolved-link failed full publish preserves all prior public bytes',snapshot(visitor,active_paths+['/sitemap.xml','/fixtures/kern-sample.png'])==baseline_hash)
        check('failed full publish does not advance published revision',read(editor,created['id'])['published_revision_id']==created['draft']['id'])
        created=result_json(revise(editor,bad_link,body=expanded),201,'correct unresolved button draft');fixed,_=publish(publisher,publication_input([created]));check('corrected link publication recovers and retains exact HTML bytes',snapshot(visitor,active_paths+['/sitemap.xml','/fixtures/kern-sample.png'])==baseline_hash)
    else:gap('dangling link rejected at save; controlled renderer/build failure still requires separate native test')
    # Publish not allowed for contributor, private preview via same backend.
    private_body=expanded.replace('Kern studio',DEMO['synthetic_body_markers']['unpublished'],1)
    private=result_json(revise(editor,created,body=private_body),201,'newer private successor save');check('new draft not live',private['published_revision_id']==created['draft']['id'] and private['draft']['id']!=created['draft']['id']);
    preview_path=f"/api/v1/content/{private['id']}/revisions/{private['draft']['id']}/preview"
    if os.getenv('GUARD_ENABLE_PREVIEW','1')=='1':
        status(anon.request(preview_path,html=True),(401,403),'anonymous preview denied');_,h,raw=status(editor.request(preview_path,html=True),200,'authorized exact revision preview');check('private preview no-store and correct body', 'no-store' in h.get('Cache-Control','') and DEMO['synthetic_body_markers']['unpublished'].encode() in raw)
    else:gap('preview endpoint disabled')
    check('all public routes/assets unchanged by new private successor',snapshot(visitor,active_paths+['/sitemap.xml','/fixtures/kern-sample.png'])==baseline_hash)
    # Publisher (also edit-capable) renames a currently published route; prior
    # release remains untouched until explicit publish of new revision.
    rename=DEMO['rename'];old=read(publisher,by_path[rename['from']]['id']);renamed=result_json(revise(publisher,old,path=rename['to']),201,'publisher saves new nested path');status(visitor.request(rename['from'],html=True),200,'old live route unchanged before publish');status(visitor.request(rename['to'],html=True),404,'new route draft not public')
    renamed_state,rename_ms=publish(publisher,publication_input([renamed]));redirect(visitor,rename['from'],rename['to'],canonical_origin);page_response(visitor,rename['to'],200,canonical_origin)
    active_paths=[rename['to'] if p==rename['from'] else p for p in active_paths];sitemap(visitor,active_paths,canonical_origin)
    check('publishing other item preserves earlier exact live revision',renamed_state['published_revisions'].get(created['id'])==created['draft']['id']);
    for unaffected in ['/services','/staff','/news',created['path']]:
        raw,_=page_response(visitor,unaffected,200,canonical_origin);check('unrelated publication no private marker in '+unaffected,DEMO['synthetic_body_markers']['unpublished'].encode() not in raw)
    check('unrelated publication preserves previous service HTML digest',digest(status(visitor.request(created['path'],html=True),200,'earlier published service')[2])==baseline_hash[created['path']])
    renamed2=result_json(revise(publisher,renamed,path=rename['then']),201,'publisher saves second rename');second_rename,rename2_ms=publish(publisher,publication_input([renamed2]));redirect(visitor,rename['from'],rename['then'],canonical_origin);redirect(visitor,rename['to'],rename['then'],canonical_origin);page_response(visitor,rename['then'],200,canonical_origin)
    active_paths=[rename['then'] if p==rename['to'] else p for p in active_paths];sitemap(visitor,active_paths,canonical_origin)
    # Historical route reclaim is allowed only by explicit contract; otherwise
    # reject, with active release untouched. Detect accepted draft separately.
    attempted=revise(publisher,renamed2,path=rename['from']);status(attempted,(201,409,422),'historical alias reclaim policy');
    if attempted[0]==201:
        reclaim=result_json(attempted,201,'historical alias reclaim draft');reclaim_req=publication_input([reclaim]);reclaim_res=publisher.post('/api/v1/site/publications',reclaim_req);status(reclaim_res,(200,201,202,409,422),'historical alias reclaim publication policy')
        if reclaim_res[0] in (200,201,202):
            reclaim_state=result_json(reclaim_res,(200,201,202),'reclaim accepted site publication')
            for _ in range(50):
                if reclaim_state['status']!='pending':break
                time.sleep(.2);reclaim_state=result_json(publisher.request('/api/v1/site/publications/'+reclaim_req['request_id']),200,'reclaim publication status')
            check('reclaimed route is valid active release',reclaim_state['status']=='published');page_response(visitor,rename['from'],200,canonical_origin);redirect(visitor,rename['to'],rename['from'],canonical_origin);redirect(visitor,rename['then'],rename['from'],canonical_origin)
            active_paths=[rename['from'] if p==rename['then'] else p for p in active_paths];sitemap(visitor,active_paths,canonical_origin)
        else:
            page_response(visitor,rename['then'],200,canonical_origin);redirect(visitor,rename['from'],rename['then'],canonical_origin)
            renamed2=result_json(revise(publisher,reclaim,path=rename['then']),201,'restore desired final canonical route draft after safe rejection')
    # Archival intent must not remove content until explicit release selection.
    archive_id=staff['id'] if DEMO['archive']['path']==staff['path'] else by_path[DEMO['archive']['path']]['id'];target=read(publisher,archive_id);archive_path='/api/v1/content/'+target['id']+'/archive';status(editor.post(archive_path,{'base_revision_id':target['draft']['id']}),403,'contributor cannot archive');old_digest=digest(status(visitor.request(target['path'],html=True),200,'archive target initially live')[2]);status(publisher.post(archive_path,{'base_revision_id':target['draft']['id']}),(200,201,204),'publisher records archive intent');check('archive intent alone leaves public bytes unchanged',digest(status(visitor.request(target['path'],html=True),200,'archive target still live')[2])==old_digest)
    archive_result,archive_ms=publish(publisher,publication_input([],archives=[target['id']]));status(visitor.request(target['path'],html=True),404,'approved archive removed from public route');active_paths.remove(target['path']);sitemap(visitor,active_paths,canonical_origin)
    # Never publish the pending private successor; explicit earlier live revision remains.
    check('publisher operations did not silently sweep newer private draft',archive_result['published_revisions'].get(created['id'])==created['draft']['id']);service_raw2,_=page_response(visitor,created['path'],200,canonical_origin);check('private marker absent from live service after unrelated publish',DEMO['synthetic_body_markers']['unpublished'].encode() not in service_raw2)
    # Only after proving unrelated publishes did not sweep private changes, explicitly approve that intended successor.
    intended,intended_ms=publish(publisher,publication_input([private]));check('explicit selected private successor becomes exact published revision',intended['published_revisions'].get(created['id'])==private['draft']['id']);approved_raw,_=page_response(visitor,created['path'],200,canonical_origin);check('formerly private marker visible only after its own explicit selection',DEMO['synthetic_body_markers']['unpublished'].encode() in approved_raw);sitemap(visitor,active_paths,canonical_origin)
    status(visitor.request('/news/guard-private',html=True),404,'unselected private article still not published after intended service approval')
    # Optional rollback based on actual confirmed endpoint. Verify entire old release, not only index.
    if os.getenv('GUARD_ENABLE_ROLLBACK')=='1':
        req={'request_id':str(uuid.uuid4()),'release_id':first_live['release_id']};status(editor.post('/api/v1/site/rollbacks',req),403,'contributor cannot roll back');r=result_json(publisher.post('/api/v1/site/rollbacks',req),(200,201,202),'publisher rollback to retained initial release');
        for _ in range(50):
            if r['status']!='pending':break
            time.sleep(.2);r=result_json(publisher.request('/api/v1/site/publications/'+req['request_id']),200,'rollback status')
        check('rollback verified active release',r['status']=='published' and bool(r.get('active_release_id')))
        restored_paths=[x['path'] for x in DEMO['release_items'] if x['indexable']]
        check('rollback exact full initial HTML/sitemap/image bytes',snapshot(visitor,restored_paths+['/sitemap.xml','/fixtures/kern-sample.png'])==initial_hash)
        status(visitor.request(created['path'],html=True),404,'rollback hides newer service route');status(visitor.request(staff['path'],html=True),404,'rollback hides newer staff route');status(visitor.request(rename['then'],html=True),404,'rollback restores earlier route map');
        check('rollback preserves current immutable private draft',read(editor,created['id'])['draft']['id']==private['draft']['id'])
    else:gap('rollback endpoint not enabled; test exact full release restoration separately')
    print('MEASURE local publication response-to-active ms (one synthetic run, no cross-platform claim):',json.dumps({'initial':initial_ms,'new_items':second_ms,'rename':rename_ms,'second_rename':rename2_ms,'archive':archive_ms}))
    gap('actual browser Gutenberg editing/reopen and keyboard/responsive measurements: separate UI suite');gap('historical DB immutability/no-row rejection, full snapshot failure/stale race, actual process/DB outage, backup/restore: separate native/integration tests')
    print(f'GUARD PHASE2A HTTP SUMMARY: {PASS} passed; {GAP} separately scoped/unverified; zero raised failures')

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print(f'GUARD PHASE2A HTTP NOT PASSED after {PASS} assertions: {exc}',file=sys.stderr);sys.exit(1)
