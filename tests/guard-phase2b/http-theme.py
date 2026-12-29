#!/usr/bin/env python3
"""Actual Phase 2B1 layout/theme HTTP acceptance; authorized synthetic only.
Uses real sessions, CSRF, immutable revisions and independent static origin.
Native renderer, browser fidelity and actual process outage are separate.
"""
import importlib.util,json,os,re,sys,time,uuid,html
from pathlib import Path
from urllib.parse import urlencode
HERE=Path(__file__).parent
S=json.loads((HERE/'fixtures/scenario.json').read_text());M=S['markers'];BASE=S['theme_baseline_version'];UP=S['theme_upgrade_version']
spec=importlib.util.spec_from_file_location('guard_v2a',HERE.parent/'guard-phase2/http-phase2.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
P='/api/v1/site/publications'


def paragraph(text):return '<!-- wp:paragraph -->\n<p>'+html.escape(text,quote=False)+'</p>\n<!-- /wp:paragraph -->'
def layout_path(kind,id):return f'/api/v1/layouts/{kind}/{id}'
def layout(s,kind,id,version=BASE):
    r=s.request(layout_path(kind,id)+'?'+urlencode({'theme_version':version})); obj=h.result_json(r,200,'authorized layout detail '+kind+':'+id);h.check('layout detail no-store','no-store' in r[1].get('Cache-Control',''));return obj

def input_layout(record,body=None,version=None):
    return {'base_revision_id':record['draft_revision_id'],'theme_version':version or record['theme_version'],**({'body':body,'contract_version':1} if body is not None else {})}

def layout_save(s,record,body,version=None):
    r=h.result_json(s.post(layout_path(record['kind'],record['id'])+'/revisions',input_layout(record,body,version)),201,'save immutable layout '+record['id']);h.check('layout exact canonical body and new revision',r['draft']['body']==body and r['draft_revision_id']==r['draft']['id'] and r['draft']['id']!=record['draft_revision_id']);return r

def pick(record):return {'kind':record['kind'],'id':record['id'],'revision_id':record['draft_revision_id']}

def publication(items=(),layouts=(),version=None,request_id=None):
    v=h.publication_input(items,request_id=request_id);v['layout_selection']=[pick(x) for x in layouts];
    if version is not None:v['theme_version']=version
    return v

def post_live(publisher,items=(),layouts=(),version=None):
    req=publication(items,layouts,version);r,_=h.publish(publisher,req);h.check('durable request exact selected layout revision IDs (canonical order independent)',sorted(r['layout_selection'],key=lambda x:(x['kind'],x['id']))==sorted(req['layout_selection'],key=lambda x:(x['kind'],x['id'])) and sorted(r['selection'],key=lambda x:x['id'])==sorted(req['selection'],key=lambda x:x['id']) and r['request_id']==req['request_id'] and r['requested_theme_version']==version);return r

def revise(s,current,template=None,**kw):
    data=h.payload(current,**kw);data['template_id']=template if template is not None else current.get('template_id');return s.post('/api/v1/content/'+current['id']+'/revisions',data)

def public_all(visitor,paths=None):
    result={};styles=set()
    for p in paths or S['initial_paths']:
        status,headers,raw=visitor.request(p,html=True);h.check('actual status '+p,status==(404 if p=='/404' else 200));h.check('no canonical block comments in public route',b'<!-- wp:' not in raw)
        result[p]=(status,headers.get('Location'),h.digest(raw),raw)
        for asset in re.findall(rb'<link[^>]+href="(/assets/theme-[a-f0-9]{64}\.css)"',raw):styles.add(asset.decode())
    h.check('one exact frozen stylesheet for site',len(styles)==1)
    for p in [*styles,'/fixtures/kern-sample.png','/sitemap.xml','/robots.txt']:
        status,headers,raw=visitor.request(p);h.check('public asset/SEO available '+p,status==200);result[p]=(status,headers.get('Location'),h.digest(raw),raw)
    style=next(iter(styles));h.check('stylesheet content-hash name matches bytes',result[style][2]==style.split('theme-')[1].split('.')[0]);return result,style

def hashes(snap):return {k:v[:3] for k,v in snap.items()}
def routes_have(snap,marker,expected=True):return all((marker.encode() in snap[path][3])==expected for path in S['initial_paths'])

def manifest(root):
    # Only read the freshly allocated test release root selected by local runner.
    assert os.getenv('GUARD_DISPOSABLE')=='1';root=Path(root).resolve(strict=True);active=(root/'current').resolve(strict=True);assert active.is_relative_to(root)
    return json.loads((active.parent/'manifest.json').read_bytes())

def preview_layout(user,record,content_id,version=None):
    q={'content_id':content_id};
    if version:q['theme_version']=version
    r=user.request(layout_path(record['kind'],record['id'])+'/revisions/'+record['draft_revision_id']+'/preview?'+urlencode(q),html=True)
    h.status(r,200,'authorized exact saved layout preview');h.check('preview no-store','no-store' in r[1].get('Cache-Control',''));h.check('preview CSP default-none and no script inline',"default-src 'none'" in r[1].get('Content-Security-Policy','') and not re.search(r'script-src[^;]*unsafe-inline',r[1].get('Content-Security-Policy','')));return r[2]

def context(user,item):
    r=user.request('/api/v1/content/'+item['id']+'/context?'+urlencode({'revision_id':item['draft']['id']}));v=h.result_json(r,200,'authorized exact content context');h.check('context no-store','no-store' in r[1].get('Cache-Control',''));return v

def main():
    if os.getenv('GUARD_DISPOSABLE')!='1':raise ValueError('Fresh synthetic disposable runtime only')
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);pub=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=pub
    users=[('editor','GUARD_EDITOR_PASSWORD'),('publisher','GUARD_PUBLISHER_PASSWORD'),('viewer','GUARD_DENIED_PASSWORD'),('layout-admin','GUARD_LAYOUT_ADMIN_PASSWORD')]
    pw=[os.environ[env] for _,env in users];assert len(set(pw))==4
    editor,publisher,viewer,designer=[h.Session(admin).login(name+'@kern.test',password,allow_denied_landing=name=='viewer') for (name,_),password in zip(users,pw)]
    anon=h.Session(admin);visitor=h.Session(pub);releaseRoot=os.environ['KERN_RELEASE_ROOT']
    theme=h.result_json(publisher.request('/api/v1/site/theme?theme_version='+BASE),200,'approved starter theme metadata');h.check('exact five starter template IDs and approved theme source',theme['theme_version']==BASE and sorted(x['id'] for x in theme['manifest']['templates'])==sorted(S['starter_template_ids']) and {'header','footer'}<=set(x['id'] for x in theme['manifest']['parts']))
    h.check('separately installed developer source version available to publisher',UP in {x['version'] for x in theme['available_versions']})
    for session in (anon,viewer):h.status(session.request('/api/v1/site/theme'),(401,403),'theme metadata denied unauthorized role')
    h.status(editor.request('/api/v1/site/theme?theme_version='+UP),403,'ordinary editor does not inspect unapproved-next-version source')
    for session in (anon,viewer,editor):
        h.status(session.request('/api/v1/layouts'),(401,403),'privileged layout list denied');h.status(session.request(layout_path('part','header')),(401,403),'privileged layout detail denied')
    listing=h.result_json(designer.request('/api/v1/layouts?theme_version='+BASE),200,'authorized layout directory');h.check('initial layout entries exact five templates and two parts',len(listing['entries'])==7 and listing['capabilities']['can_edit_layouts'] and not listing['capabilities']['can_publish_layouts'])
    header=layout(designer,'part','header');footer=layout(designer,'part','footer');articleLayout=layout(designer,'template','article')
    h.check('fresh default layout bytes and null pointers',header['draft_revision_id'] is None and header['published_revision_id'] is None and h.digest(header['source']['body'].encode())==header['source']['sha256'])
    header_body=paragraph(M['header_override'])+'\n\n<!-- wp:kern/navigation /-->'
    for session in (publisher,editor):
        h.status(session.post(layout_path('part','header')+'/revisions',input_layout(header,header_body)),403,'non-layout author save denied');h.status(session.post(layout_path('part','header')+'/reset',input_layout(header)),403,'non-layout author reset denied')
    h.status(designer.post(layout_path('part','header')+'/revisions',input_layout(header,header_body),token=False),419,'layout write CSRF denied')
    for bad in ['<!-- wp:kern/content /-->','<!-- wp:kern/field {"key":"summary"} /-->','<!-- wp:kern/part {"id":"header"} /-->','<!-- wp:kern/navigation /-->\n\n<!-- wp:kern/navigation /-->','<script>void 0</script>','<!-- wp:paragraph --><p style="position:fixed">Unsafe probe</p><!-- /wp:paragraph -->']:
        h.result_json(designer.post(layout_path('part','header')+'/revisions',input_layout(header,bad)),422,'unsafe/unsupported layout body rejected');h.check('rejected layout leaves draft pointer unchanged',layout(designer,'part','header')['draft_revision_id'] is None)
    header1=layout_save(designer,header,header_body);h.status(designer.post(layout_path('part','header')+'/revisions',input_layout(header,header_body)),409,'layout concurrent stale base denied');h.check('stale layout body not overwritten',layout(designer,'part','header')['draft_revision_id']==header1['draft_revision_id'])
    # Ordinary content editor cannot inject a layout slot or incompatible template.
    seed=h.items(editor); byPath={x['path']:x for x in seed}; service=h.read(editor,byPath[S['service_path']]['id']);article=h.read(editor,byPath['/news/first-announcement']['id']);about=h.read(editor,byPath['/about']['id'])
    h.result_json(revise(editor,service,body='<!-- wp:kern/content /-->'),422,'ordinary body may not invoke layout placeholder');h.result_json(revise(editor,service,template='article'),422,'ordinary service rejects incompatible article template')
    h.result_json(revise(editor,service,template='special'),422,'cannot bind custom template before its approved source goes live')
    # First explicit base site release does not sweep the saved header draft.
    items=[h.read(editor,byPath[path]['id']) for path in S['initial_paths']]
    h.status(designer.post(P,publication(items,[header1],BASE)),403,'layout designer cannot activate release')
    init=post_live(publisher,items,version=BASE); h.check('first themed release does not select saved header draft',init['theme_version']==BASE and init['published_layout_revisions']=={})
    baseline,style0=public_all(visitor);h.check('saved unselected header globally absent',routes_have(baseline,M['header_override'],False));h.check('draft-only route remains nonpublic',visitor.request('/news/guard-private',html=True)[0]==404)
    mf=manifest(releaseRoot);h.check('manifest theme source identity and CSS digest',mf['theme']['version']==BASE and mf['theme']['digest']==init['theme_digest'] and mf['theme']['stylesheet']['path']==style0 and mf['theme']['stylesheet']['sha256']==baseline[style0][2] and not mf['theme']['overrides'])
    selectedPreview=preview_layout(designer,header1,service['id']);h.check('authorized layout preview shows explicitly selected draft',M['header_override'].encode() in selectedPreview and M['header_override'].encode() not in baseline[S['service_path']][3]);h.status(editor.request(layout_path('part','header')+'/revisions/'+header1['draft_revision_id']+'/preview',html=True),403,'ordinary editor denied private layout draft preview')
    ctx=context(editor,service);h.check('ordinary content context uses prior live layout',ctx['theme_version']==BASE and M['header_override'] not in ctx['context']['header_html']);h.check('context/public exact CSS identity',ctx['context']['stylesheet']['sha256']==baseline[style0][2] and h.digest(ctx['context']['stylesheet']['bytes'].encode())==baseline[style0][2])
    context_path='/api/v1/content/'+service['id']+'/context?revision_id='+service['draft']['id'];h.status(viewer.request(context_path),403,'viewer private editor context denied');h.status(anon.request(context_path),(401,403),'anonymous private context denied');h.status(editor.request('/api/v1/content/'+service['id']+'/context?revision_id='+article['draft']['id']),404,'cross-item revision context denied')
    # Save different body draft plus selected service. Only service changes;
    # neither header nor about private drafts may be swept.
    about_private=h.result_json(revise(editor,about,body=paragraph(M['unrelated_content_draft'])),201,'save unrelated private body');
    expanded=h.fixture(h.FIX/'expanded',h.V2['positive'][0]);service_new=h.result_json(revise(editor,service,body=expanded+'\n\n'+paragraph(M['selected_content']),fields={'summary':M['field_text']}),201,'save selected service expanded draft')
    out=post_live(publisher,[service_new]);pub1,_=public_all(visitor);h.check('selected service body live, unrelated body/layout drafts not leaked',M['selected_content'].encode() in pub1[S['service_path']][3] and routes_have(pub1,M['header_override'],False) and M['unrelated_content_draft'].encode() not in pub1['/about'][3] and pub1['/about'][2]==baseline['/about'][2]);
    # Select exact header revision only. All public pages use same shared marker.
    out=post_live(publisher,layouts=[header1]);pub2,_=public_all(visitor);h.check('selected header override affects each route, unselected body remains prior',routes_have(pub2,M['header_override']) and M['unrelated_content_draft'].encode() not in pub2['/about'][3] and out['published_layout_revisions']['part:header']==header1['draft_revision_id'])
    oldRelease=out['release_id']; oldHashes=hashes(pub2); oldManifest=manifest(releaseRoot);h.check('manifest exact override revision and source/body digests',oldManifest['theme']['entries']['part:header']['revision_id']==header1['draft_revision_id'] and oldManifest['theme']['entries']['part:header']['body_sha256']==h.digest(header_body.encode()))
    header2=layout_save(designer,header1,paragraph(M['header_newer_private'])+'\n\n<!-- wp:kern/navigation /-->');h.status(publisher.post(P,publication(layouts=[header1])),409,'stale layout publication selection denied')
    h.check('stale selection preserves exact live site bytes',hashes(public_all(visitor)[0])==oldHashes)
    # Select a different footer and article layout, not the newest header.
    footer1=layout_save(designer,footer,paragraph(M['footer_override']));article_body='<!-- wp:kern/part {"id":"header"} /-->\n\n'+paragraph(M['template_override'])+'\n\n<!-- wp:kern/field {"key":"summary"} /-->\n\n<!-- wp:kern/field {"key":"published_on"} /-->\n\n<!-- wp:kern/content /-->\n\n<!-- wp:kern/part {"id":"footer"} /-->'
    article1=layout_save(designer,articleLayout,article_body);out=post_live(publisher,layouts=[footer1,article1]);pub3,_=public_all(visitor);h.check('selected footer/Article template and previous header only',routes_have(pub3,M['footer_override']) and routes_have(pub3,M['header_override']) and routes_have(pub3,M['header_newer_private'],False) and M['template_override'].encode() in pub3['/news/first-announcement'][3] and M['template_override'].encode() not in pub3['/about'][3]);
    h.check('actual publication contains exact selected layout map',out['published_layout_revisions']=={'part:header':header1['draft_revision_id'],'part:footer':footer1['draft_revision_id'],'template:article':article1['draft_revision_id']})
    # Explicit source version update, retain prior selected overrides even
    # while a newer private header draft exists. Source CSS width changes.
    upgraded=post_live(publisher,version=UP);pub4,style1=public_all(visitor);h.check('compatible theme upgrade retains live overrides and changes CSS digest',upgraded['theme_version']==UP and upgraded['published_layout_revisions']==out['published_layout_revisions'] and routes_have(pub4,M['header_override']) and routes_have(pub4,M['header_newer_private'],False) and style1!=style0 and routes_have(pub4,M['footer_override']))
    h.check('theme upgrade metadata distinguishes draft base/source version change',layout(designer,'part','header',UP)['source_changed'] is True)
    h.check('ordinary content editor now sees newly approved custom template', 'special' in [x['id'] for x in h.result_json(editor.request('/api/v1/site/theme'),200,'editor active theme')['manifest']['templates']])
    service_special=h.result_json(revise(editor,service_new,template='special'),201,'service selects custom developer template');about_now=h.read(editor,about['id']);about_special=h.result_json(revise(editor,about_now,template='special',body=about['draft']['body']),201,'page selects same developer template');out=post_live(publisher,[service_special,about_special]);pub5,_=public_all(visitor)
    h.check('developer custom template usable by page and service independently',all(b'Special compatible layout' in pub5[x][3] for x in [S['service_path'],'/about']) and b'Special compatible layout' not in pub5['/staff'][3] and h.read(editor,service['id'])['template_id']=='special' and h.read(editor,about['id'])['template_id']=='special')
    mf=manifest(releaseRoot);h.check('manifest exact custom template binding for both types',mf['theme']['item_templates'][S['service_path']]['id']==mf['theme']['item_templates']['/about']['id']=='special')
    # Explicit reset to current approved version, preserving every old revision.
    current=layout(designer,'part','header',UP);h.status(designer.post(layout_path('part','header')+'/reset',input_layout(header1,version=UP)),409,'stale reset base denied')
    reset=h.result_json(designer.post(layout_path('part','header')+'/reset',input_layout(current)),201,'explicit current-source reset draft');h.check('reset is new immutable default revision, exact current source',reset['draft']['mode']=='default' and reset['draft']['base_theme_version']==UP and reset['draft']['id']!=header2['draft_revision_id'] and reset['draft']['body']==reset['source']['body'] and reset['published_revision_id']==header1['draft_revision_id'])
    h.check('reset draft does not alter prior public bytes',hashes(public_all(visitor)[0])==hashes(pub5));out=post_live(publisher,layouts=[reset]);pub6,style2=public_all(visitor);h.check('selected reset activates current developer default, not private or old override',routes_have(pub6,'Updated source header 0.2.0') and routes_have(pub6,M['header_override'],False) and routes_have(pub6,M['header_newer_private'],False) and out['published_layout_revisions']['part:header']==reset['draft_revision_id'])
    hist=h.result_json(designer.request(layout_path('part','header')+'/revisions'),200,'immutable layout history');h.check('reset preserves exact historical override revisions and source identity',{x['id']:x['body'] for x in hist['revisions']}.get(header1['draft_revision_id'])==header_body and header2['draft_revision_id'] in {x['id'] for x in hist['revisions']})
    # Valid layout syntax, unresolved actual public route causes durable failed
    # build, distinct from preflight malformed body. Prior exact release stays.
    dangling='<!-- wp:buttons --><div class="wp-block-buttons"><!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/guard-layout-missing-target">Missing synthetic target</a></div><!-- /wp:button --></div><!-- /wp:buttons -->'
    bad=layout_save(designer,reset,dangling+'\n\n<!-- wp:kern/navigation /-->');req=publication(layouts=[bad]);fail=h.result_json(publisher.post(P,req),422,'actual full layout build unresolved route fails');h.check('durable failed layout build receipt and exact request',fail['status']=='failed' and fail['request_id']==req['request_id'] and fail['active_release_id']==out['active_release_id'] and fail['published_layout_revisions']['part:header']==reset['draft_revision_id'])
    replay=h.result_json(publisher.post(P,req),422,'failed same-request replay');h.check('failed replay exact terminal receipt',replay['request_id']==fail['request_id'] and replay['active_release_id']==fail['active_release_id']);h.status(publisher.post(P,{**req,'layout_selection':[]}),409,'same request ID cannot change selection');h.check('failed layout build retains exact preceding live routes/assets',hashes(public_all(visitor)[0])==hashes(pub6))
    # Revert to earlier exact theme/part/content/assets; newer dirty drafts and
    # historical reset/override revisions must survive the rollback.
    rollback=h.result_json(publisher.post('/api/v1/site/rollbacks',{'request_id':str(uuid.uuid4()),'release_id':oldRelease}),(200,202),'coherent themed rollback');
    for _ in range(50):
        if rollback['status']!='pending':break
        time.sleep(.2);rollback=h.result_json(publisher.request(P+'/'+rollback['request_id']),200,'rollback status')
    h.check('rollback exact theme and selected layout revision',rollback['status']=='published' and rollback['theme_version']==BASE and rollback['published_layout_revisions']=={'part:header':header1['draft_revision_id']})
    restored,_=public_all(visitor);h.check('coherent themed rollback restores exact prior route/status/content/assets',hashes(restored)==oldHashes)
    restoredManifest=manifest(releaseRoot);h.check('rollback exact prior theme/layout metadata',restoredManifest['theme']==oldManifest['theme'])
    h.check('rollback preserves later draft content binding and layout body',h.read(editor,service['id'])['draft']['id']==service_special['draft']['id'] and layout(designer,'part','header',UP)['draft_revision_id']==bad['draft_revision_id'])
    h.check('never publishes previously omitted private draft',visitor.request('/news/guard-private',html=True)[0]==404)
    print(f'GUARD PHASE2B1 THEME HTTP SUMMARY: {h.PASS} passed, zero raised failures. Actual browser, native DB constraints/worker fault and process outage separate.')

if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD PHASE2B1 THEME HTTP NOT PASSED after {h.PASS} checks: {e}',file=sys.stderr);sys.exit(1)
