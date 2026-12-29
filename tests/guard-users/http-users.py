#!/usr/bin/env python3
"""Actual publisher-only user provisioning, disposable PostgreSQL/Laravel."""
import concurrent.futures, importlib.util, json, os, pathlib, secrets, subprocess, sys, uuid
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_phase2',HERE.parent/'guard-phase2/http-phase2.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
U='/api/v1/users';P='/api/v1/site/publications';C='/api/v1/content'
SAFE_KEYS={'id','name','email','role','layout_edit','created_at'}
all_secrets=[]
def password():
    value='Guard-'+secrets.token_hex(18)+'!'
    all_secrets.append(value);return value
def input_for(email,role='editor',name='Guard synthetic new user',pw=None):
    if pw is None:pw=password()
    return dict(name=name,email=email,role=role,password=pw,password_confirmation=pw)
def clean(result,expected,label):
    h.status(result,expected,label)
    # Confirm no submitted secret appears in response, including errors, with
    # no secrets in assertion labels or diagnostics.
    h.check(label+' no password or hash fields/secrets',all(s.encode() not in result[2] for s in all_secrets) and b'"password_hash"' not in result[2] and b'"remember_token"' not in result[2])
    if result[0] in (200,201,422,429):
        obj=json.loads(result[2]);h.check(label+' no debug internals',not {'trace','exception','file','line'}&set(obj));
        decoded=json.dumps(obj,ensure_ascii=False);h.check(label+' no escaped credential values',all(json.dumps(secret,ensure_ascii=False)[1:-1] not in decoded for secret in all_secrets));return obj
    return None
def safe_row(row,body=None):
    h.check('exact safe user DTO only',set(row)==SAFE_KEYS and isinstance(row['id'],int) and isinstance(row['layout_edit'],bool) and row['role'] in ('editor','publisher','viewer'))
    if body:
        h.check('exact normalized name/email/role and no layout privilege',row['name']==body['name'].strip() and row['email']==body['email'].strip().lower() and row['role']==body['role'] and row['layout_edit'] is False)
def create(pub,body):
    row=clean(pub.post(U,body),201,'authorized Publisher create')
    safe_row(row,body);return row
def inspect(checks):
    proc=subprocess.run(['php',str(HERE/'inspect.php')],input=json.dumps(checks),text=True,capture_output=True,timeout=20,check=False)
    assert proc.returncode==0,'disposable safe hash check failed';return json.loads(proc.stdout)
def login(admin,role,env=None,body=None):
    if body:return h.Session(admin).login(body['email'].strip().lower(),body['password'],allow_denied_landing=body['role']=='viewer')
    return h.Session(admin).login(role+'@kern.test',os.environ[env],allow_denied_landing=role=='viewer')
def list_users(s,q='',per=25,page=1):
    r=s.request(U+'?'+h.urlencode({'q':q,'per_page':per,'page':page}))
    j=clean(r,200,'authorized user directory')
    h.check('directory private no-store and exact pagination DTO','no-store' in r[1].get('Cache-Control','') and set(j)=={'items','page','per_page','total','last_page','capabilities'} and j['capabilities']=={'can_create':True} and j['page']==page and j['per_page']==per)
    for item in j['items']:safe_row(item)
    return j
def deny_users(s,label,body):
    clean(s.request(U),403,label+' user list denied')
    clean(s.post(U,body),403,label+' user creation denied')
    h.status(s.request('/admin/users',html=True),403,label+' users admin page denied')
def page_data(title,path):
    return {'type':'page','title':title,'path':path,'fields':{},'body':'<!-- wp:paragraph -->\n<p>Guard synthetic page.</p>\n<!-- /wp:paragraph -->','contract_version':1,**({'seo':{'noindex':True}} if path=='/404' else {})}
def primary(admin,public):
    publisher=login(admin,'publisher','GUARD_PUBLISHER_PASSWORD');editor=login(admin,'editor','GUARD_EDITOR_PASSWORD');viewer=login(admin,'viewer','GUARD_DENIED_PASSWORD');layout=login(admin,'layout-admin','GUARD_LAYOUT_ADMIN_PASSWORD')
    guest=h.Session(admin);guest.login_form()
    denied=input_for('guard-denied@kern.test')
    before=list_users(publisher);h.check('explicit disposable actor baseline only',before['total']==4)
    for actor,label in [(editor,'Editor'),(viewer,'Viewer'),(layout,'layout editor')]:deny_users(actor,label,denied)
    clean(guest.request(U),401,'anonymous user list denied')
    clean(guest.post(U,denied),401,'anonymous valid-CSRF creation denied')
    h.status(guest.request('/admin/users',html=True),(302,401,403),'anonymous Users admin denied')
    clean(publisher.post(U,denied,token=None),419,'Publisher without CSRF denied')
    h.check('denial and CSRF attempts cannot create user',list_users(publisher)['total']==4)
    bodies=[input_for('  Guard-New-Publisher@kern.test  ','publisher','  Guard New Publisher  '),input_for('guard-new-editor@kern.test','editor','Guard New Editor'),input_for('guard-new-viewer@kern.test','viewer','Guard New Viewer')]
    created=[create(publisher,x) for x in bodies]
    h.check('distinct newly created actual user IDs',len({r['id'] for r in created})==3)
    checks={r['email']:b['password'] for r,b in zip(created,bodies)};db=inspect(checks)
    h.check('real DB password hashes validate with exact new secret, no plaintext or layout roles',db['count']==7 and all(r and r['hash_verified'] and r['not_plaintext'] and not r['layout_edit'] and r['id']==x['id'] and r['role']==x['role'] for x in created for r in [db['accounts'][x['email']]]))
    # Original publisher retains role/session; exact duplicate attempts do not
    # alter previously existing account/password.
    for email in ('GUARD-NEW-PUBLISHER@kern.test',' PUBLISHER@kern.test '):
        clean(publisher.post(U,input_for(email)),422,'case-insensitive collision rejected')
    matched=list_users(publisher,'guard-new');h.check('literal casefold search and ordered user IDs',matched['total']==3 and [r['name'] for r in matched['items']]==sorted(r['name'] for r in matched['items']))
    h.check('search wildcard % is literal',list_users(publisher,'%')['total']==0)
    h.check('search wildcard underscore is literal',list_users(publisher,'_')['total']==0)
    h.check('duplicate collision preserves immutable accounts/passwords',inspect(checks)==db)
    # Every new role independently authenticates; no app impersonation.
    np,ne,nv=[login(admin,None,body=b) for b in bodies]
    h.status(np.request('/admin/users',html=True),200,'new Publisher actual Users route')
    h.check('new Publisher can read safe directory',list_users(np)['total']==7)
    child=input_for('guard-new-publisher-created@kern.test','viewer');child_row=create(np,child)
    checks[child_row['email']]=child['password'];db=inspect(checks)
    h.check('new Publisher really creates a safe Viewer account without altering earlier roles',db['count']==8 and db['accounts'][child_row['email']]['hash_verified'] and db['accounts'][child_row['email']]['not_plaintext'] and db['accounts'][child_row['email']]['layout_edit'] is False)
    deny_users(ne,'new Editor',denied);deny_users(nv,'new Viewer',denied)
    for sess,label,expected in [(np,'Publisher',200),(ne,'Editor',200),(nv,'Viewer',403)]:
        h.status(sess.request(C),expected,'new '+label+' actual content read')
        h.status(sess.request('/api/v1/media'),expected,'new '+label+' actual media read')
        h.status(sess.request('/api/v1/layouts'),200 if label=='Publisher' else 403,'new '+label+' actual layout read')
        clean(sess.post('/api/v1/layouts/part/header/reset',{'theme_version':'0.1.0','base_revision_id':None}),403,'new '+label+' cannot modify layout')
    home=clean(ne.post(C,page_data('Guard created editor home','/')),201,'new Editor actual content creation')
    fallback=clean(np.post(C,page_data('Guard created publisher fallback','/404')),201,'new Publisher actual content creation')
    clean(nv.post(C,page_data('Guard viewer denied','/denied-viewer')),403,'new Viewer content creation denied')
    pick={'request_id':str(uuid.uuid4()),'selection':[{'id':x['id'],'revision_id':x['draft']['id']} for x in (home,fallback)],'archive_ids':[],'layout_selection':[],'theme_version':'0.1.0'}
    clean(ne.post(P,pick),403,'new Editor publication denied');clean(nv.post(P,pick),403,'new Viewer publication denied')
    outcome=clean(np.post(P,pick),200,'new Publisher exact selected publication')
    h.check('new Publisher really activates selected static site',outcome['status']=='published' and all(outcome['published_revisions'][x['id']]==x['draft']['id'] for x in (home,fallback)))
    visitor=h.Session(public);r=visitor.request('/',html=True);h.status(r,200,'actual public selected page')
    h.check('public static HTML has no user directory emails or credentials',all(x['email'].encode() not in r[2] for x in created) and all(x.encode() not in r[2] for x in all_secrets))
    for path in ('/admin/users',U,'/register','/api/v1/users/'+str(created[0]['id'])):h.status(visitor.request(path),404,'no public user API or registration')
    for method,path in [('GET','/register'),('POST','/register'),('GET',U+'/'+str(created[0]['id'])),('PATCH',U+'/'+str(created[0]['id'])),('DELETE',U+'/'+str(created[0]['id'])),('POST',U+'/'+str(created[0]['id'])+'/disable'),('POST',U+'/invite')]:
        h.status(np.request(path,method,{'role':'publisher'} if method!='GET' else None,csrf=np.csrf),(404,405),'unsupported account management action unavailable')
    h.check('no implicit role or credential modifications',inspect(checks)==db)

def validation(admin):
    root=login(admin,'publisher','GUARD_PUBLISHER_PASSWORD')
    legacy=subprocess.run(['php',str(HERE/'inspect.php'),'legacy-case'],text=True,capture_output=True,timeout=20,check=False)
    assert legacy.returncode==0,'explicit disposable mixed-case legacy fixture failed'
    old=inspect({'viewer@kern.test':os.environ['GUARD_DENIED_PASSWORD']})
    h.check('real existing mixed-case account hash preserved before collision test',old['accounts']['viewer@kern.test']['email']=='Viewer@kern.test' and old['accounts']['viewer@kern.test']['hash_verified'])
    clean(root.post(U,input_for('viewer@kern.test')),422,'existing mixed-case legacy email collision')
    h.check('existing mixed-case account not rewritten',inspect({'viewer@kern.test':os.environ['GUARD_DENIED_PASSWORD']})==old)
    for invalid_query in ['page=0','page=100001','per_page=11','q%5B%5D=x','q='+('x'*121),'sort=role']:
        clean(root.request(U+'?'+invalid_query),422,'reject invalid directory query')
    clean(root.request(U,'POST',input_for('guard-form@kern.test'),csrf=root.csrf,form=True),422,'non-JSON account creation denied')
    clean(root.post(U+'?role=publisher',input_for('guard-query@kern.test')),422,'query parameter mutation denied')
    workers=[input_for('guard-validation-publisher-'+str(i)+'@kern.test','publisher') for i in range(4)]
    for b in workers:create(root,b)
    a,b,c,d=[login(admin,None,body=x) for x in workers]
    baseline=inspect({})['count']
    def reject(actor,fn,label):
        body=input_for('guard-invalid-'+uuid.uuid4().hex+'@kern.test')
        fn(body);clean(actor.post(U,body),422,label)
    for key,value in [('role','admin'),('role','layout-admin'),('layout_edit',True),('kern_layout_edit',True),('kern_role','publisher'),('id',1),('remember_token','synthetic-junk'),('email_verified_at','2026-12-29')]:
        reject(a,lambda x,k=key,v=value:x.update({k:v}),'reject unknown or escalatory field '+key)
    for key,value in [('name',' '),('name','X'*121),('email','not-an-email'),('email','ü@example.test'),('email','x'*250+'@kern.test'),('role',None)]:
        reject(b,lambda x,k=key,v=value:x.update({k:v}),'reject invalid bounded '+key)
    def pw_invalid(actor,pw,label,confirm=True):
        # Fixed synthetic boundary marker is not a credential used for login.
        all_secrets.append(pw)
        reject(actor,lambda x:x.update(password=pw,password_confirmation=pw if confirm else password()),label)
    for pw,label in [('X'*13,'13-byte/character password rejected'),('X'*73,'73-byte password rejected'),('界'*25,'75-byte UTF8 password rejected'),('ab\x00'+'X'*14,'NUL password rejected'),('ab\n'+'X'*14,'control password rejected')]:pw_invalid(c,pw,label)
    pw_invalid(c,'Guard-Mismatch-'+secrets.token_hex(6),'mismatched confirmation rejected',False)
    h.check('all rejected mutations leave account table unchanged',inspect({})['count']==baseline)
    # Positive exact boundaries with no trimming; use separate authorized actors.
    for actor,pw,tag in [(b,'X'*14,'min14'),(c,'界'*24,'max72utf8')]:
        all_secrets.append(pw);record=input_for('guard-'+tag+'@kern.test',pw=pw)
        row=create(actor,record);obs=inspect({row['email']:pw})['accounts'][row['email']]
        h.check('exact accepted password-boundary hash verification',obs['hash_verified'] and obs['not_plaintext'])
    # Independent HTTP requests submitted concurrently. The app's disposable
    # server may serialize; this proves collision-safe outcome, not timing.
    race1=input_for('Guard-Collision@kern.test');race2=input_for('guard-collision@kern.test')
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures=[pool.submit(actor.post,U,body) for actor,body in [(a,race1),(b,race2)]]
        results=[f.result(timeout=40) for f in futures]
    h.check('two concurrent HTTP casefold submissions one success and one conflict',sorted(r[0] for r in results)==[201,422])
    for r in results:clean(r,(201,422),'casefold concurrent create result')
    h.check('casefold duplicate only one committed account',list_users(root,'guard-collision')['total']==1)
    # One actual dedicated new Publisher rate bucket, separate from validation.
    for i in range(10):clean(d.post(U,input_for('not-an-email')),422,'bounded invalid attempt before throttle')
    blocked=d.post(U,input_for('guard-rate-blocked@kern.test'));clean(blocked,429,'11th Publisher creation attempt rate limited')
    h.check('bounded retry header and no blocked account',blocked[1].get('Retry-After') is not None and list_users(root,'guard-rate-blocked')['total']==0)
    h.check('only two valid password boundary accounts and one race winner persisted',inspect({})['count']==baseline+3)

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test' and os.getenv('DB_HOST')=='127.0.0.1'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    if len(sys.argv)>1 and sys.argv[1]=='validation':validation(admin)
    else:primary(admin,public)
    log=pathlib.Path(os.environ['KERN_RELEASE_ROOT']).parent/'admin.log'
    assert log.is_file(),'disposable admin log unavailable'
    log_bytes=log.read_bytes()
    h.check('actual admin log contains no submitted password values or escaped equivalents',all(s.encode() not in log_bytes and json.dumps(s,ensure_ascii=False)[1:-1].encode() not in log_bytes for s in all_secrets))
    print(f'GUARD USERS HTTP SUMMARY {h.PASS} passed; zero raised failures.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD USERS HTTP NOT PASSED after {h.PASS}: {type(e).__name__}: {e}',file=sys.stderr);sys.exit(1)
