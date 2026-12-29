#!/usr/bin/env python3
"""Actual explicit neutral starter initialization; normal disposable install."""
import importlib.util,json,os,pathlib,subprocess,sys
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location('guard_generic',HERE.parent/'guard-generic/http-generic.py')
generic=importlib.util.module_from_spec(spec);spec.loader.exec_module(generic)
h=generic.h;g=generic.g;C=generic.C;P=generic.P

def invoke(email=None,ok=True):
    assert os.environ.get('GUARD_DISPOSABLE')=='1' and os.environ.get('DB_DATABASE')=='kern_test'
    assert os.environ.get('DB_HOST')=='127.0.0.1' and os.environ.get('APP_ENV')=='local'
    args=['php','artisan','kern:site:init']+([] if email is None else ['--admin-email='+email])
    r=subprocess.run(args,cwd=ROOT,capture_output=True,text=True,timeout=30,check=False)
    h.check('actual starter init command '+('succeeds' if ok else 'refuses'),(r.returncode==0)==ok)
    if ok:return json.loads(r.stdout)
    return None

def inspect_db():
    # Real DB inspection only, on the inherited disposable local test database.
    p=subprocess.run(['php',str(HERE/'inspect.php')],cwd=ROOT,capture_output=True,text=True,timeout=30,check=False)
    assert p.returncode==0,p.stderr
    return json.loads(p.stdout)

def details(s,rows):
    return {r['path']:h.result_json(s.request(C+'/'+r['id']),200,'exact current starter draft '+r['path']) for r in rows}

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    existing=len(sys.argv)>1 and sys.argv[1]=='existing'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    visitor=h.Session(public)
    h.check('normal core bootstrap still has zero pages before explicit init',h.items(editor)==[])
    initial=inspect_db()
    h.check('normal no fake account created by initializer bootstrap',initial['users']==4 and initial['items']==[] and initial['requests']==0)
    invoke(None,False);invoke('missing@kern.test',False);invoke('editor@kern.test',False);invoke('viewer@kern.test',False)
    h.check('invalid or nonpublisher author leaves content/user/release state exact',inspect_db()==initial)
    before={}
    if existing:
        custom=generic.saved(editor,'page','My existing Home','/')
        other=generic.saved(editor,'page','Existing private content','/existing-kept')
        before=details(editor,h.items(editor))
        h.check('preexisting protected Home and unrelated content remain private',len(before)==2)
        # Simulate explicitly archived protected claim in this owned local test
        # database to ensure initializer never restores or steals it.
        p=subprocess.run(['php',str(HERE/'inspect.php'),'archive-home'],cwd=ROOT,capture_output=True,text=True,timeout=30,check=False)
        assert p.returncode==0,p.stderr
        archived=inspect_db();invoke('publisher@kern.test',False)
        h.check('archived protected owner refuses all page writes, no 404 or restoration',inspect_db()==archived and not any(r['path']=='/404' for r in archived['items']))
        # Only synthetic harness restores prior test setup, not the initializer.
        p=subprocess.run(['php',str(HERE/'inspect.php'),'restore-home-test'],cwd=ROOT,capture_output=True,text=True,timeout=30,check=False)
        assert p.returncode==0,p.stderr
    established=invoke('publisher@kern.test')
    h.check('initializer reports no publication change',established['publication_changed'] is False and set(established['pages'])=={'/','/404'})
    h.check('protected Home exact created or preserved status',established['pages']['/']['status']==('preserved' if existing else 'created'))
    h.check('missing 404 neutral page created',established['pages']['/404']['status']=='created')
    rows=h.items(editor);current=details(editor,rows);state=inspect_db()
    h.check('only two intended protected draft pages plus any earlier content',set(current)==({'/','/404','/existing-kept'} if existing else {'/','/404'}))
    h.check('all pages private, no new accounts or publication ledger',state['users']==4 and state['requests']==0 and all(p['published_revision_id'] is None for p in current.values()))
    h.check('neutral 404 explicit noindex and approved fallback template',current['/404']['title']=='Page not found' and current['/404']['seo']['noindex'] is True and current['/404']['template_id']=='not-found' and 'The requested page could not be found.' in current['/404']['draft']['body'])
    if existing:
        for path in ['/','/existing-kept']:h.check('exact prior custom draft and revision preserved '+path,current[path]['draft']==before[path]['draft'] and current[path]['id']==before[path]['id'])
    else:
        h.check('neutral Home visible approved default template and editable paragraph',current['/']['title']=='Home' and current['/']['template_id']=='home' and '<h1 class="wp-block-heading">Home</h1>' in current['/']['draft']['body'] and '<p></p>' in current['/']['draft']['body'])
    for path in ('/','/404'):
        item=current[path];record=established['pages'][path]
        h.check('CLI result exact immutable draft identity '+path,item['id']==record['item_id'] and item['draft']['id']==record['revision_id'])
        ctx=h.result_json(editor.request(C+'/'+item['id']+'/context?revision_id='+item['draft']['id']),200,'approved neutral draft context '+path)
        h.check('approved default home/fallback template context '+path,ctx['template_id']==('home' if path=='/' else 'not-found'))
        if record['status']=='created':
            dbrow=next(x for x in state['items'] if x['path']==path)
            h.check('created immutable revision authored by actual existing publisher',dbrow['author']=='publisher@kern.test')
    second=invoke('publisher@kern.test')
    h.check('idempotent repeat reports two preserved exact identities',all(x['status']=='preserved' for x in second['pages'].values()) and all(second['pages'][p]['item_id']==established['pages'][p]['item_id'] and second['pages'][p]['revision_id']==established['pages'][p]['revision_id'] for p in ('/','/404')))
    h.check('idempotent repeat leaves all DB revisions/routes/users/ledger exact',inspect_db()==state)
    h.status(visitor.request('/',html=True),503,'no implicit public release from initializer')
    h.check('site release still inactive',h.result_json(publisher.request(P+'/latest'),200,'initial private publication ledger') is None)
    release=generic.pub(publisher,[current['/'],current['/404']],version='0.1.0')
    h.check('only explicit complete selection activates starter release',release['status']=='published')
    h.status(visitor.request('/',html=True),200,'selected Home public')
    fallback=visitor.request('/404',html=True);h.status(fallback,404,'selected fallback real 404')
    h.check('fallback public neutral copy and noindex',b'Page not found' in fallback[2] and b'noindex,follow' in fallback[2])
    if existing:h.status(visitor.request('/existing-kept',html=True),404,'unselected unrelated private draft remains withheld')
    after=inspect_db();third=invoke('publisher@kern.test')
    h.check('explicit repeat on existing published site is a no-op, no more release requests',all(x['status']=='preserved' for x in third['pages'].values()) and inspect_db()==after)
    print(f'GUARD STARTER INIT HTTP SUMMARY {h.PASS} passed; zero raised failures; existing={existing}.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD STARTER INIT NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
