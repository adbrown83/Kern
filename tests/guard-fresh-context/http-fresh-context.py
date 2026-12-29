#!/usr/bin/env python3
"""Normal empty install: private preview/context before complete public site."""
import importlib.util, os, pathlib, sys, hashlib
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_generic',HERE.parent/'guard-generic/http-generic.py')
generic=importlib.util.module_from_spec(spec);spec.loader.exec_module(generic)
h=generic.h;g=generic.g;C=generic.C;P=generic.P

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    guest=h.Session(admin);visitor=h.Session(public)
    h.check('normal first installation contains no content',h.items(editor)==[])
    page=generic.saved(editor,'page','Fresh private page','/fresh-page')
    ctxpath=C+'/'+page['id']+'/context?revision_id='+page['draft']['id']
    previewpath=C+'/'+page['id']+'/revisions/'+page['draft']['id']+'/preview'
    ctx=h.result_json(editor.request(ctxpath),200,'solitary first saved Page context works without homepage/404')
    style=ctx['context']['stylesheet']
    h.check('approved normal starter page context exact nonempty trusted CSS',ctx['template_id']=='page' and ctx['theme_version']=='0.1.0' and hashlib.sha256(style['bytes'].encode()).hexdigest()==style['sha256'] and style['path']=='/assets/theme-'+style['sha256']+'.css')
    h.check('first incomplete draft context uses protected real theme parts',ctx['context']['header_html'].startswith('<header') and ctx['context']['footer_html'].startswith('<footer'))
    preview=editor.request(previewpath,html=True);h.status(preview,200,'solitary first saved Page preview works without homepage/404')
    h.check('exact saved body safely rendered in private no-store preview',b'Guard synthetic Fresh private page' in preview[2] and 'no-store' in preview[1].get('Cache-Control','') and style['path'].encode() in preview[2])
    h.status(viewer.request(ctxpath),403,'viewer first-page context denied')
    h.status(viewer.request(previewpath,html=True),403,'viewer private preview denied')
    h.status(guest.request(ctxpath),(401,403),'anonymous private context denied')
    anonymous_preview=guest.request(previewpath,html=True)
    h.status(anonymous_preview,(302,401,403),'anonymous private preview denied')
    h.check('anonymous preview response omits exact draft body',b'Guard synthetic Fresh private page' not in anonymous_preview[2])
    h.status(visitor.request('/fresh-page',html=True),503,'first draft has no static public release')
    h.status(editor.post(P,g.publication([page],version='0.1.0')),403,'ordinary contributor cannot publish incomplete draft')
    h.status(publisher.post(P,g.publication([page],version='0.1.0'),token=None),419,'publisher mutation without CSRF denied')
    h.result_json(publisher.post(P,g.publication([page],version='0.1.0')),422,'first incomplete site cannot publish even with approved theme')
    h.check('incomplete publication creates no ledger',h.result_json(publisher.request(P+'/latest'),200,'fresh ledger') is None)
    after=h.result_json(editor.request(C+'/'+page['id']),200,'first draft after denied mutations')
    h.check('failed mutations leave exact private revision and body unchanged',after['draft']==page['draft'] and after['published_revision_id'] is None)
    omitted=generic.saved(editor,'page','Fresh withheld private draft','/fresh-withheld')
    private_preview=editor.request(previewpath,html=True);h.status(private_preview,200,'first page preview still works with unrelated draft')
    h.check('private preview never silently includes unrelated draft',b'Fresh withheld private draft' not in private_preview[2])
    home=generic.saved(editor,'page','Fresh home','/')
    home_context=h.result_json(editor.request(C+'/'+home['id']+'/context?revision_id='+home['draft']['id']),200,'private home context works before 404')
    h.check('home uses actual approved Home template',home_context['template_id']=='home')
    h.result_json(publisher.post(P,g.publication([home,page],version='0.1.0')),422,'homepage without fallback cannot publish')
    h.status(visitor.request('/',html=True),503,'still no active release without fallback')
    fallback=generic.saved(editor,'page','Fresh fallback','/404')
    initial=generic.pub(publisher,[home,fallback,page],version='0.1.0')
    h.check('first complete explicit selection activates successfully',initial['status']=='published')
    out=visitor.request('/fresh-page',html=True);h.status(out,200,'selected fresh page public after complete release')
    h.check('public page exact saved synthetic body',b'Guard synthetic Fresh private page' in out[2] and b'Fresh withheld private draft' not in out[2])
    h.status(visitor.request('/fresh-withheld',html=True),404,'unselected private first-install draft omitted from public release')
    withheld=h.result_json(editor.request(C+'/'+omitted['id']),200,'unselected private draft retained')
    h.check('unrelated draft remains exact and unpublished',withheld['draft']==omitted['draft'] and withheld['published_revision_id'] is None)
    h.status(visitor.request('/404',html=True),404,'public fallback actual 404 status')
    h.status(editor.request(ctxpath),200,'existing live complete-site context still works')
    print(f'GUARD FRESH CONTEXT HTTP SUMMARY {h.PASS} passed; zero raised failures.')
if __name__=='__main__':
    try:main()
    except Exception as e: print(f'GUARD FRESH CONTEXT HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
