#!/usr/bin/env python3
"""Actual own-profile/password/logout/session gates on disposable Laravel/PG."""
import copy,importlib.util,json,os,pathlib,secrets,subprocess,sys,uuid
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_media',HERE.parent/'guard-media/http-media.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);h=m.h;g=m.g
A='/api/v1/profile';PW=A+'/password';C=m.C;P=m.P
sensitive=[]
def fresh():
    value='Guard-'+secrets.token_hex(20)+'!'
    sensitive.append(value);return value
def inspect(email,old=None,new=None,mode='read'):
    p=subprocess.run(['php',str(HERE/'inspect.php')],input=json.dumps(dict(email=email,old=old,new=new,mode=mode)),text=True,capture_output=True,check=False,timeout=30)
    assert p.returncode==0,'synthetic profile DB proof failed: '+mode
    try:return json.loads(p.stdout)
    except json.JSONDecodeError:raise AssertionError('synthetic profile DB proof returned no JSON: '+mode) from None
def clean(result,expected,label):
    h.status(result,expected,label)
    raw=result[2]
    h.check(label+' no submitted secret or token/hash field',all(v.encode() not in raw and json.dumps(v,ensure_ascii=False)[1:-1].encode() not in raw for v in sensitive) and b'"remember_token"' not in raw and b'"password_hash"' not in raw)
    if result[0] in (200,422,429,503):
        obj=json.loads(raw)
        h.check(label+' no debug internals',not {'trace','exception','file','line'}&set(obj));return obj
    return None
def own(s,email,role,layout=False):
    r=s.request(A);obj=clean(r,200,'actual authenticated own profile')
    h.check('exact own safe DTO, private no-store and identity only',set(obj)=={'id','name','email','role','layout_edit'} and obj['email']==email and obj['role']==role and obj['layout_edit'] is layout and isinstance(obj['id'],int) and 'no-store' in r[1].get('Cache-Control',''));return obj
def payload(current,new=None,confirm=None,**extra):
    new=new if new is not None else fresh()
    confirmation=new if confirm is None else confirm
    for v in (current,new,confirmation):
        if isinstance(v,str) and v and v not in sensitive:sensitive.append(v)
    return dict(current_password=current,password=new,password_confirmation=confirmation,**extra)
def login(admin,role,pw=None):
    if pw is None:pw=os.environ[{'publisher':'GUARD_PUBLISHER_PASSWORD','editor':'GUARD_EDITOR_PASSWORD','viewer':'GUARD_DENIED_PASSWORD','layout-admin':'GUARD_LAYOUT_ADMIN_PASSWORD'}[role]]
    if pw not in sensitive:sensitive.append(pw)
    return h.Session(admin).login(role+'@kern.test',pw,allow_denied_landing=role=='viewer')
def rejected_login(admin,email,pw):
    s=h.Session(admin);token=s.login_form();r=s.request('/login','POST',{'email':email,'password':pw,'_token':token['X-CSRF-TOKEN']},form=True,html=True)
    h.status(r,(302,303,422),'actual old password login denied')
    h.check('old login cannot establish authenticated session',s.request(A)[0]==401)
def primary(admin,public):
    old=os.environ['GUARD_PUBLISHER_PASSWORD'];new=fresh()
    first=login(admin,'publisher');second=login(admin,'publisher');editor=login(admin,'editor');viewer=login(admin,'viewer');layout=login(admin,'layout-admin')
    info=own(first,'publisher@kern.test','publisher');h.check('two independent Publisher sessions same own ID',own(second,'publisher@kern.test','publisher')==info)
    own(editor,'editor@kern.test','editor');own(viewer,'viewer@kern.test','viewer');own(layout,'layout-admin@kern.test','editor',True)
    clean(first.request(A+'?user_id='+str(info['id']+1)),422,'own profile hidden identity query denied')
    h.status(first.request(A+'/'+str(info['id']+1)),404,'other account profile route unavailable')
    landing=viewer.request('/admin',html=True);h.status(landing,(302,303),'Viewer normal Studio landing redirects to own profile')
    h.check('exact own profile redirect without CMS privilege',landing[1].get('Location','').endswith('/admin/profile'))
    h.status(viewer.request('/admin/profile',html=True),200,'Viewer own profile page allowed')
    h.status(viewer.request('/api/v1/users'),403,'Viewer own profile does not grant Users')
    h.status(viewer.request(C),403,'Viewer own profile does not grant editorial content')
    h.status(editor.request('/api/v1/users'),403,'Editor own profile does not grant Users')
    guest=h.Session(admin);guest.login_form();clean(guest.request(A),401,'anonymous own profile denied');clean(guest.post(PW,payload(old)),401,'anonymous valid-CSRF password change denied')
    h.status(guest.request('/admin/profile',html=True),(302,401,403),'anonymous own profile page denied')
    seeded=inspect('publisher@kern.test',old,new,'remember')
    h.check('real two persisted Publisher sessions and synthetic remember token before change',seeded['sessions']>=2 and seeded['remember_present'] and seeded['old_hash_matches'] and not seeded['new_hash_matches'])
    other_before=inspect('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    # Explicit baseline selected public release; account operations may not
    # rewrite or revoke independent static delivery.
    home=m.page(editor,'Guard profile home','/',g.paragraph('Guard public page'))
    fallback=m.page(editor,'Guard profile fallback','/404',g.paragraph('Guard not found'))
    release=m.publish(first,[home,fallback],'0.1.0');visitor=h.Session(public);before=m.snapshot(visitor)
    clean(first.post(PW,payload(old,new),token=None),419,'password change missing CSRF denied')
    clean(first.post(PW,payload(old,new,role='publisher',user_id=999)),422,'hidden actor/role targeting denied')
    clean(first.post(PW,payload('incorrect synthetic current credential',new)),422,'incorrect current password denied')
    clean(first.post(PW+'?id=999',payload(old,new)),422,'password hidden identity query denied')
    check=inspect('publisher@kern.test',old,new)
    h.check('denied mutations preserve exact original hash/session/token/role',check==seeded)
    h.check('denied mutations leave selected static origin exact',g.hashes(m.snapshot(visitor))==g.hashes(before))
    original_csrf=first.csrf['X-CSRF-TOKEN']
    # Capture actual pre-rotation session cookies and rows. A concurrently
    # finishing old request could persist one after the delete. Emulate
    # precisely that persistence race in this owned disposable DB.
    old_cookies=[([copy.copy(cookie) for cookie in session.jar],session.csrf.copy()) for session in (first,second)]
    def stale_sessions():
        replays=[]
        for cookies,token in old_cookies:
            stale=h.Session(admin)
            for cookie in cookies:stale.jar.set_cookie(copy.copy(cookie))
            stale.csrf=token.copy();replays.append(stale)
        return replays
    context=h.result_json(first.request(C+'/'+home['id']+'/context?revision_id='+home['draft']['id']),200,'actual approved theme for credential route test')['context']
    css_paths=[context['stylesheet']['path']]
    for key in ('gallery','heading-design','paragraph-design'):
        css=HERE.parent.parent/'resources/kern'/(key+'-v1.css')
        css_paths.append('/assets/kern-'+key+'-'+h.digest(css.read_bytes())+'.css')
    private_asset=m.created(editor,'primary.png','Guard private credential test image')
    for path in css_paths+[private_asset['src']]:h.status(first.request(path),200,'actual current actor can access protected asset before rotation')
    captured=inspect('publisher@kern.test',old,new,'capture-sessions')
    h.check('exact authenticated pre-rotation persisted sessions captured locally',captured['sessions']>=2)
    changed=clean(first.post(PW,payload(old,new)),200,'actual own current-password change')
    h.check('literal success message and forced login destination only',changed=={'message':'Password changed. Sign in again.','redirect':'/login'})
    after=inspect('publisher@kern.test',old,new)
    h.check('real database hash changed, old fails and all actor sessions/remember token revoked',after['new_hash_matches'] and after['new_not_plaintext'] and not after['old_hash_matches'] and after['sessions']==0 and not after['remember_present'] and after['role']==seeded['role'] and after['layout_edit']==seeded['layout_edit'] and after['email']==seeded['email'])
    for session in (first,second):clean(session.request(A),401,'old same-actor session revoked')
    # Restore the same old authenticated rows before each protected route
    # (not merely a guest cookie already cleared by a previous request).
    for path in [A,'/admin','/admin/profile',C,'/api/v1/users','/api/v1/media','/api/v1/layouts']+css_paths+[private_asset['src']]:
        replayed=inspect('publisher@kern.test',old,new,'replay-sessions')
        h.check('synthetic exact old persisted session rows reinserted to model late write',replayed['sessions']==captured['sessions'])
        a,b=stale_sessions()
        html_mode=path.startswith('/admin')
        clean(a.request(path,html=html_mode),(302,401) if html_mode else 401,'credential-bound stale session replay denied '+path)
        clean(b.request(A),401,'second actual old same actor row denied')
        h.check('replayed old sessions cannot remain authenticated or resurrect',inspect('publisher@kern.test',old,new)['sessions']==0)
    inspect('publisher@kern.test',mode='drop-captured-sessions')
    clean(second.post(PW,payload(new)),(401,419),'revoked same-actor session CSRF cannot mutate credentials')
    first.login_form();h.check('password change invalidates authenticated session and rotates CSRF token',first.csrf['X-CSRF-TOKEN']!=original_csrf)
    h.check('unrelated actor database identity/hash/sessions unaffected',inspect('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])==other_before)
    own(editor,'editor@kern.test','editor');own(viewer,'viewer@kern.test','viewer');own(layout,'layout-admin@kern.test','editor',True)
    rejected_login(admin,'publisher@kern.test',old)
    renewed=login(admin,'publisher',new);h.check('actual new password login retains exact own profile authority',own(renewed,'publisher@kern.test','publisher')==info)
    h.status(renewed.request('/api/v1/users'),200,'new password Publisher retains original permission')
    h.check('existing selected publication identity and all public bytes unchanged after password rotation',h.result_json(renewed.request(P+'/latest'),200,'same selected release')['release_id']==release['release_id'] and g.hashes(m.snapshot(visitor))==g.hashes(before))
    # Ordinary independent logout is CSRF-protected, not GET; only its own
    # session ends, other actor already reauthenticated remains valid.
    h.status(editor.request('/logout'),405,'GET logout unavailable')
    h.status(editor.post('/logout',{},token=None),419,'logout missing CSRF denied')
    own(editor,'editor@kern.test','editor')
    token=editor.csrf['X-CSRF-TOKEN'];h.status(editor.post('/logout',{}),(302,303),'actual authenticated POST logout')
    clean(editor.request(A),401,'logout invalidates actor session')
    editor.login_form();h.check('ordinary logout rotates guest CSRF',editor.csrf['X-CSRF-TOKEN']!=token)
    own(renewed,'publisher@kern.test','publisher')
    # Missing pre-upgrade marker with a real authenticated session must
    # fail closed even though the stored credential and role still match.
    inspect('layout-admin@kern.test',mode='strip-marker')
    clean(layout.request(A),401,'real authenticated session with missing credential marker denied')
    h.check('missing marker never lazily initialized on protected request',inspect('layout-admin@kern.test')['sessions']==0)
    own(renewed,'publisher@kern.test','publisher')
    for route in ['/admin/profile',A,PW]:h.status(visitor.request(route),404,'public static origin no private account path')
def validation(admin):
    pub=login(admin,'publisher');ed=login(admin,'editor');view=login(admin,'viewer')
    pold=os.environ['GUARD_PUBLISHER_PASSWORD'];eold=os.environ['GUARD_EDITOR_PASSWORD'];vold=os.environ['GUARD_DENIED_PASSWORD']
    # Independent synthetic preexisting raw current password (legacy) to
    # distinguish exact current/new bytes from trimming by HTTP middleware.
    legacy='  Guard exact legacy current '+secrets.token_hex(8)+'  ';sensitive.append(legacy)
    inspect('layout-admin@kern.test',legacy,mode='legacy-password')
    lay=login(admin,'layout-admin',legacy)
    pb=inspect('publisher@kern.test',pold);eb=inspect('editor@kern.test',eold)
    for data,label in [
        (payload('invalid synthetic current',fresh()),'incorrect current'),
        (payload(pold,pold),'same current and new password'),
        (payload(pold,fresh(),'mismatch synthetic confirmation'),'mismatch confirmation'),
        (payload(pold,fresh(),user_id=123),'hidden account targeting'),
        (payload(pold,fresh(),layout_edit=True),'privilege mutation')]:clean(pub.post(PW,data),422,'reject '+label)
    r=pub.post(PW,payload(pold));clean(r,429,'sixth durable Publisher attempt throttled')
    h.check('durable retry header',r[1].get('Retry-After') is not None)
    for secret,label in [('x'*13,'minimum characters'),('x'*73,'maximum UTF8 bytes'),('界'*25,'multibyte bound'),(' '*14,'blank password'),('Guard\\x00'+'x'*14,'control/NUL')]:
        data=secret.replace('\\x00','\x00');sensitive.append(data);clean(ed.post(PW,payload(eold,data)),422,'reject '+label)
    clean(ed.post(PW,payload(eold)),429,'independent editor attempt throttle')
    h.check('both denied actor hashes and sessions unchanged',inspect('publisher@kern.test',pold)==pb and inspect('editor@kern.test',eold)==eb)
    # Exact 14 Unicode characters with leading/trailing space allowed (not
    # entirely blank), exact 72 UTF-8 bytes valid in a separate actor.
    short=' Guard x12345 ';assert len(short)==14;sensitive.append(short)
    too_current='q'*1025;sensitive.append(too_current)
    clean(view.post(PW,payload(too_current,short)),422,'current password bounded')
    clean(view.request(PW,'POST',payload(vold,short),csrf=view.csrf,form=True),422,'password change requires exact JSON not form')
    clean(view.post(PW,payload(vold,short)),200,'actual exact 14-character Viewer new password')
    row=inspect('viewer@kern.test',vold,short);h.check('Viewer exact whitespace-preserving hash and role unchanged',row['new_hash_matches'] and not row['old_hash_matches'] and row['role']=='viewer' and not row['layout_edit'])
    renewed=login(admin,'viewer',short);own(renewed,'viewer@kern.test','viewer')
    long='界'*24;sensitive.append(long);assert len(long.encode())==72
    clean(lay.post(PW,payload(legacy,long)),200,'actual raw legacy current and exact 72-byte new password')
    row=inspect('layout-admin@kern.test',legacy,long);h.check('legacy exact current and Unicode password changed without role/layout mutation',row['new_hash_matches'] and not row['old_hash_matches'] and row['role']=='editor' and row['layout_edit'])
    renewed_lay=login(admin,'layout-admin',long);own(renewed_lay,'layout-admin@kern.test','editor',True)
def nondb(admin):
    old=os.environ['GUARD_PUBLISHER_PASSWORD'];new=fresh()
    first=login(admin,'publisher');second=login(admin,'publisher');before=inspect('publisher@kern.test',old,new)
    own(first,'publisher@kern.test','publisher')
    clean(first.post(PW,payload(old,new)),503,'non-database session driver password rotation fails closed')
    h.check('unsupported session driver leaves old hash/token/role unchanged',inspect('publisher@kern.test',old,new)==before)
    own(first,'publisher@kern.test','publisher');own(second,'publisher@kern.test','publisher')
def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test' and os.getenv('DB_HOST')=='127.0.0.1'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    mode=sys.argv[1] if len(sys.argv)>1 else 'primary'
    if mode=='validation':validation(admin)
    elif mode=='nondb':nondb(admin)
    else:primary(admin,public)
    log=pathlib.Path(os.environ['KERN_RELEASE_ROOT']).parent/'admin.log';assert log.is_file()
    raw=log.read_bytes();h.check('actual admin log contains no submitted password values/escaped equivalents',all(v.encode() not in raw and json.dumps(v,ensure_ascii=False)[1:-1].encode() not in raw for v in sensitive))
    print(f'GUARD PROFILE HTTP SUMMARY {h.PASS} passed; zero raised failures; mode={mode}.')
if __name__=='__main__':
    try:main()
    except Exception as e:
        msg=str(e)
        for value in sensitive:msg=msg.replace(value,'[synthetic secret removed]')
        print(f'GUARD PROFILE HTTP NOT PASSED after {h.PASS}: {type(e).__name__}: {msg}',file=sys.stderr);sys.exit(1)
