#!/usr/bin/env python3
"""Actual generic installation and optional source lifecycle acceptance.
Fresh local PostgreSQL/admin/static only; the runner first verifies empty
bootstrap and then provisions an explicit synthetic authorized test actor.
"""
import importlib.util, json, os, re, subprocess, sys, uuid, time
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location('guard_theme',HERE.parent/'guard-phase2b/http-theme.py')
g=importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
h=g.h
P='/api/v1/site/publications'
T='/api/v1/site/theme'
C='/api/v1/content'
CORE={'page','article'}
NOTE={'type':'field-note','title':'Guard field note','path':'/notes/guard-field-note',
      'fields':{'observation':'Synthetic <script>alert(1)</script> & field observation','observed_on':'2027-01-02'}}
EXPECTED_CORE_TEMPLATES={'home','page','article','archive','not-found'}
VERSION='0.1.0'

def types(s):
    r=h.result_json(s.request(C+'-types'),200,'actual content descriptors')
    return {d['type']:d for d in r['types']}

def theme(s):
    return h.result_json(s.request(T),200,'actual approved active theme')

def create(s,t,title,path,fields=None,template=None):
    payload={'type':t,'title':title,'path':path,'fields':fields or {},'body':g.paragraph('Guard synthetic '+title),'contract_version':1}
    if template is not None: payload['template_id']=template
    if path=='/404': payload['seo']={'noindex':True}
    return s.post(C,payload)

def saved(s,t,title,path,fields=None,template=None):
    r=h.result_json(create(s,t,title,path,fields,template),201,'real create '+t)
    h.check('actual persisted title/path/type and private pointer',r['type']==t and r['title']==title and r['path']==path and r['published_revision_id'] is None)
    return r

def source(alias,allow):
    assert os.environ.get('GUARD_DISPOSABLE')=='1' and os.environ.get('DB_DATABASE')=='kern_test'
    assert os.environ.get('APP_ENV') in ('local','testing') and os.environ.get('DB_HOST') in ('127.0.0.1','localhost','::1')
    assert alias in {'generic-add','generic-remove-unused','generic-remove-bound','generic-remove-override','generic-remove-type','generic-remove-effective','generic-remove-race'}
    result=subprocess.run(['php','artisan','kern:theme:import',alias],cwd=ROOT,check=False,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=45)
    h.check('actual approved developer source '+alias+(' imported' if allow else ' denied'), (result.returncode==0)==allow)

def pub(p,items=(),layouts=(),version=None):
    return g.post_live(p,items,layouts,version)

def manifest():
    return g.manifest(os.environ['KERN_RELEASE_ROOT'])

def public(v):
    m=manifest();paths=set(m['routes'])|set(m['redirects'])|set(m['asset_sha256'])|{'/sitemap.xml','/robots.txt','/services','/staff','/news/guard-private','/manifest.json'}
    out={}
    for path in sorted(paths):
        status,headers,body=v.request(path,html=True)
        expected=m['routes'][path]['status'] if path in m['routes'] else (m['redirects'][path]['status'] if path in m['redirects'] else (200 if path in m['asset_sha256'] or path in ('/sitemap.xml','/robots.txt') else 404))
        h.check('actual independent static expected status '+path,status==expected)
        out[path]=(status,headers.get('Location'),h.digest(body),body)
    return out

def same(v,before):
    h.check('exact preceding public bytes/status/Location intact',g.hashes(public(v))==g.hashes(before))

def main():
    assert os.environ.get('GUARD_DISPOSABLE')=='1'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']); origin=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=origin
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    designer=h.Session(admin).login('layout-admin@kern.test',os.environ['GUARD_LAYOUT_ADMIN_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    guest=h.Session(admin); visitor=h.Session(origin)
    d=types(editor); h.check('genuine starter registry core Page and Article only',set(d)==CORE and d['page']['fields']==[])
    h.check('fresh generic install has no content or fictional data',h.items(editor)==[])
    h.status(editor.request('/admin/fixture',html=True),404,'generic normal authenticated legacy fixture route unavailable')
    core=theme(editor); h.check('fresh approved theme exact five starter templates/header footer only',
        set(t['id'] for t in core['manifest']['templates'])==EXPECTED_CORE_TEMPLATES and set(t['id'] for t in core['manifest']['parts'])=={'header','footer'})
    h.check('fresh theme defaults are core only',set(core['manifest']['content_type_defaults'])==CORE)
    for t in ('service','staff','field-note'):
        h.result_json(create(editor,t,'Denied type','/denied-'+t,{}),422,'unregistered type rejected before approved activation')
    h.status(viewer.request(C+'-types'),403,'viewer denied registry')
    h.status(guest.request(C+'-types'),(401,403),'anonymous denied registry')
    h.check('rejected types leave generic registry empty',h.items(editor)==[])
    home=saved(editor,'page','Guard generic homepage','/')
    fallback=saved(editor,'page','Guard generic fallback','/404')
    article=saved(editor,'article','Guard generic article','/news/guard-article',{'summary':'Synthetic summary','published_on':'2027-01-02'})
    h.result_json(publisher.post(P,h.publication_input([home,fallback,article])),422,'normal first publication may not silently use legacy v1 without approved theme version')
    h.check('missing explicit first theme leaves no durable publication request',h.result_json(publisher.request(P+'/latest'),200,'fresh publication ledger') is None)
    h.check('missing explicit first theme leaves public origin inactive',visitor.request('/',html=True)[0]==503)
    initial=pub(publisher,[home,fallback,article],version=VERSION);base=public(visitor)
    h.check('explicit initial release has only selected core routes',set(manifest()['routes'])=={'/','/404','/news/guard-article'})
    h.check('generic public HTML lacks all fictional starter site identity and pages',
      all(x not in base['/'][3] for x in (b'Kern Demo Company',b'Sample Person',b'/services',b'/staff')))
    page=h.HTML();page.feed(base['/'][3].decode('utf-8'))
    expectedOrigin=os.environ.get('KERN_SITE_ORIGIN','https://kern.example.test')
    h.check('generic public canonical reflects configured site origin',page.canon==[expectedOrigin.rstrip('/')+'/'])
    h.check('generic release does not include the demo fixture image', '/fixtures/kern-sample.png' not in manifest()['asset_sha256'] and visitor.request('/fixtures/kern-sample.png')[0]==404)
    h.check('core routes independently rendered',b'Guard generic homepage' in base['/'][3] and b'Guard generic article' in base['/news/guard-article'][3])
    source('generic-add',True)
    h.check('merely importing does not change active editorial registry',set(types(editor))==CORE)
    h.result_json(create(editor,'field-note',NOTE['title'],NOTE['path'],NOTE['fields']),422,'custom type rejected before approved activation')
    addition=pub(publisher,version='0.2.0'); d=types(editor)
    h.check('explicit selected source activates additional descriptor, not a demo type',set(d)==CORE|{'field-note'})
    note=d['field-note']; h.check('actual generic descriptor label/plural/prefix and exact typed fields',note['label']=='Field Note' and note['plural_label']=='Field Notes' and note['path_prefix']=='/notes' and {f['name']:f['type'] for f in note['fields']}=={'observation':'string','observed_on':'date'})
    h.check('new approved source activates optional generic templates',set(t['id'] for t in theme(editor)['manifest']['templates'])==EXPECTED_CORE_TEMPLATES|{'note-detail','alternate-page','unused-page','override-page'})
    for fields in ({},{'observation':'missing date'},{'observation':'bad','observed_on':'2027-02-31'},{'observation':'x'*121,'observed_on':'2027-01-02'},{**NOTE['fields'],'unknown':'x'}):
        h.result_json(create(editor,'field-note',NOTE['title'],NOTE['path'],fields),422,'registry rejects incompatible required field/date/bounds/unknown')
    h.result_json(create(editor,'field-note',NOTE['title'],NOTE['path'],NOTE['fields'],'alternate-page'),422,'registry denies incompatible template')
    h.status(create(viewer,'field-note',NOTE['title'],NOTE['path'],NOTE['fields']),403,'viewer cannot create generic custom type')
    entry=saved(editor,'field-note',NOTE['title'],NOTE['path'],NOTE['fields'])
    h.check('generic note fields preserved exactly in immutable draft',entry['fields']==NOTE['fields'])
    result=h.result_json(editor.request(C+'?type=field-note&q='+h.urlencode({'q':'field observation'}).split('=',1)[1]),200,'actual generic field query')
    h.check('generic field searchable, not fixed summary/role clauses',[i['id'] for i in result['items']]==[entry['id']])
    h.check('custom field-note remains private until selected',visitor.request(NOTE['path'],html=True)[0]==404)
    source('generic-remove-type',False)
    source('generic-remove-effective',False)
    source('generic-remove-race',True)
    h.check('pre-imported future removal does not activate or change active descriptors',theme(editor)['manifest']['version']=='0.2.0')
    alt=saved(editor,'page','Guard alternate page','/guard-alternate',{},'alternate-page')
    h.check('actual draft template binding exact field',alt['template_id']=='alternate-page')
    preLive=public(visitor);source('generic-remove-bound',False);same(visitor,preLive)
    h.status(publisher.post(P,g.publication(version='0.8.0')),422,'pre-imported source removal rechecks newer exact draft binding at activation')
    h.check('rejected activation preserves old source identity',theme(editor)['manifest']['version']=='0.2.0');same(visitor,preLive)
    selected=pub(publisher,[entry,alt]); old=public(visitor); oldManifest=manifest()
    noteHtml=old[NOTE['path']][3]
    h.check('custom note uses generic default layout and escapes typed field literally',b'Guard field note layout' in noteHtml and b'&lt;script&gt;' in noteHtml and b'<script>alert(1)</script>' not in noteHtml and b'2027-01-02' in noteHtml)
    h.check('live custom binding exact frozen source',oldManifest['theme']['item_templates'][NOTE['path']]['id']=='note-detail' and oldManifest['theme']['item_templates'][alt['path']]['id']=='alternate-page')
    source('generic-remove-bound',False);same(visitor,old)
    # Clear draft binding only, leaving old published revision referencing it.
    changed=h.result_json(g.revise(editor,alt,template='page'),201,'clear draft optional template by explicit save')
    h.check('draft change does not overwrite live binding',changed['template_id']=='page' and changed['published_revision_id']==alt['draft']['id'])
    source('generic-remove-bound',False);same(visitor,old)
    source('generic-remove-unused',True);new=pub(publisher,version='0.3.0');after=public(visitor)
    h.check('unreferenced optional template legally removed while remaining binding live',
      'unused-page' not in {t['id'] for t in theme(editor)['manifest']['templates']} and manifest()['theme']['item_templates'][alt['path']]['id']=='alternate-page')
    override=g.layout(designer,'template','override-page','0.3.0')
    body=('<!-- wp:kern/part {"id":"header"} /-->\n\n'+g.paragraph('Guard saved optional template override')+'\n\n<!-- wp:kern/content /-->\n\n<!-- wp:kern/part {"id":"footer"} /-->')
    ov=g.layout_save(designer,override,body,'0.3.0')
    h.check('unselected optional template override saved but not public',ov['draft_revision_id'] and not ov['published_revision_id'])
    source('generic-remove-override',False);same(visitor,after)
    ovLive=pub(publisher,layouts=[ov]);withOv=public(visitor)
    source('generic-remove-override',False);same(visitor,withOv)
    source('generic-remove-type',False);same(visitor,withOv)
    # Rollback retained exact old source including the removed unused template;
    # later content/layout drafts are not rewritten or silently published.
    req={'request_id':str(uuid.uuid4()),'release_id':selected['release_id']}
    rollback=h.result_json(publisher.post('/api/v1/site/rollbacks',req),(200,202),'actual historical source rollback')
    for _ in range(50):
        if rollback['status']!='pending':break
        time.sleep(.2);rollback=h.result_json(publisher.request(P+'/'+rollback['request_id']),200,'rollback receipt')
    h.check('rollback restores explicit old version',rollback['status']=='published' and rollback['theme_version']=='0.2.0')
    same(visitor,old)
    h.check('rollback old frozen manifest exact theme metadata',manifest()['theme']==oldManifest['theme'])
    h.check('old source optional template available again without rewriting current drafts',
      'unused-page' in {t['id'] for t in theme(editor)['manifest']['templates']} and h.read(editor,alt['id'])['draft']['id']==changed['draft']['id'] and g.layout(designer,'template','override-page','0.3.0')['draft_revision_id']==ov['draft_revision_id'])
    # Historical rollback to core-only version must not silently delete later
    # custom records or leave them writable under an unavailable schema.
    req={'request_id':str(uuid.uuid4()),'release_id':initial['release_id']}
    back=h.result_json(publisher.post('/api/v1/site/rollbacks',req),(200,202),'rollback to earlier core-only frozen registry')
    for _ in range(50):
        if back['status']!='pending':break
        time.sleep(.2);back=h.result_json(publisher.request(P+'/'+back['request_id']),200,'rollback core receipt')
    h.check('rollback to core-only source succeeded',back['status']=='published' and back['theme_version']==VERSION)
    same(visitor,base)
    inactive=types(editor)
    h.check('owned later custom history remains readable but explicitly inactive',set(inactive)==CORE|{'field-note'} and inactive['field-note']['active'] is False and all(inactive[t]['active'] for t in CORE))
    locked=h.read(editor,entry['id']);h.check('inactive item retained exact immutable draft and no publication authority',locked['draft']['id']==entry['draft']['id'] and locked['fields']==entry['fields'] and locked['published_revision_id'] is None and not locked['capabilities']['can_edit'] and not locked['capabilities']['can_publish'])
    h.status(g.revise(editor,locked,body=g.paragraph('Rejected inactive edit')),403,'inactive save denied')
    h.status(publisher.post(C+'/'+entry['id']+'/archive',{'base_revision_id':entry['draft']['id']}),403,'inactive archive denied')
    h.result_json(create(editor,'field-note','Rejected inactive record','/notes/inactive',NOTE['fields']),422,'inactive create denied')
    inactive_pub=publisher.post(P,g.publication([locked]))
    h.status(inactive_pub,(403,409,422),'inactive publication denied')
    h.check('inactive later draft still exact and private',h.read(editor,entry['id'])['draft']['id']==entry['draft']['id'] and visitor.request(NOTE['path'],html=True)[0]==404)
    print(f'GUARD GENERIC HTTP SUMMARY {h.PASS} passed; zero raised failures. Native invalid schema and browser acceptance separate.')

if __name__=='__main__':
    try:main()
    except Exception as e: print(f'GUARD GENERIC HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
