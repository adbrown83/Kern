#!/usr/bin/env python3
"""Actual bounded Heading design, immutable mixed-style release and rollback."""
import importlib.util,json,os,pathlib,re,subprocess,sys,uuid
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_gallery',HERE.parent/'guard-gallery/http-gallery.py')
gal=importlib.util.module_from_spec(spec);spec.loader.exec_module(gal)
h=gal.h;g=gal.g;m=gal.m;C=gal.C;P=gal.P
FIX=HERE.parent.parent/'contracts/fixtures/heading-style-exploration'
def fixture(name):return (FIX/(name+'.html')).read_text()
def detail(s,id):return h.read(s,id)
def ctx(editor,item,styles,version='0.1.0'):
    result=h.result_json(editor.request(C+'/'+item['id']+'/context?revision_id='+item['draft']['id']),200,'actual approved saved Heading context')
    context=result['context'];h.check('exact chosen theme and per-page style closure',result['theme_version']==version and set(context.get('block_styles',{}))==set(styles))
    tokens=context['style_tokens']
    expected_colors={'text':'#1b2520','background':'#ffffff'} if version=='0.1.0' else {'text':'#26365b','background':'#ece4c6'}
    expected_spacing={'1':'0.5rem','2':'1rem','3':'1.5rem','4':'2rem'} if version=='0.1.0' else {'1':'0.75rem','2':'1.25rem','3':'1.75rem','4':'2.25rem'}
    h.check('exact immutable theme palette/spacing DTO',tokens['version']==1 and {r['slug']:r['color'] for r in tokens['palette']}==expected_colors and {r['slug']:r['size'] for r in tokens['spacing']}==expected_spacing)
    return context
def preview(editor,item,context):
    r=editor.request(C+'/'+item['id']+'/revisions/'+item['draft']['id']+'/preview',html=True);h.status(r,200,'authorized exact saved Heading preview')
    h.check('private preview no-store and frozen theme linked','no-store' in r[1].get('Cache-Control','') and context['stylesheet']['path'].encode() in r[2])
    for record in context.get('block_styles',{}).values():h.check('preview core style before frozen theme',record['path'].encode() in r[2] and r[2].index(record['path'].encode())<r[2].index(context['stylesheet']['path'].encode()))
    return r[2]
def styles(visitor,editor,anon,manifest,expected,route_styles):
    actual=manifest.get('block_styles',{})
    h.check('exact selected site core style closure',set(actual)==set(expected) and ('block_styles' in manifest)==bool(expected))
    for key,record in actual.items():
        h.check('exact approved immutable style manifest identity',set(record)=={'version','sha256','path'} and record['version']==1 and re.fullmatch(r'[a-f0-9]{64}',record['sha256']) is not None and record['path']=='/assets/kern-'+key+'-'+record['sha256']+'.css')
        r=visitor.request(record['path']);h.status(r,200,'selected public immutable style')
        h.check('exact public approved stylesheet bytes, MIME, digest',h.digest(r[2])==record['sha256'] and r[1].get('Content-Type','').split(';')[0]=='text/css' and manifest['asset_sha256'][record['path']]==record['sha256'])
        private=editor.request(record['path']);h.status(private,200,'authorized same core stylesheet')
        h.check('private and public approved style bytes identical',private[2]==r[2])
        h.status(anon.request(record['path'],html=True),(302,401,403),'guest private style denied')
    for route,keys in route_styles.items():
        r=visitor.request(route,html=True);h.status(r,404 if route=='/404' else 200,'actual selected route status')
        for key in ('heading-design','gallery'):
            marker=('/assets/kern-'+key+'-').encode()
            h.check('public page only links its exact required core styles: '+route+' '+key,(marker in r[2])==(key in keys))
            if key in keys:h.check('core styles link before theme',r[2].index(marker)<r[2].index(b'/assets/theme-'))
    return actual
def revise(editor,item,body):
    old=detail(editor,item['id'])
    saved=h.result_json(g.revise(editor,old,body=body),201,'exact immutable selected Heading revision')
    h.check('revision exact authored canonical bytes and unchanged live pointer',saved['draft']['body']==body and saved['draft']['id']!=old['draft']['id'] and saved['published_revision_id']==old['published_revision_id'])
    return saved
def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test' and os.getenv('DB_HOST')=='127.0.0.1'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    designer=h.Session(admin).login('layout-admin@kern.test',os.environ['GUARD_LAYOUT_ADMIN_PASSWORD'])
    anon=h.Session(admin);visitor=h.Session(public)
    base=fixture('native-controls-reset');styled=fixture('native-controls-edited')
    h.check('independently measured native reset and styled first sibling',fixture('base')==fixture('reset') and 'margin-bottom:0;' in styled and styled.count('wp:heading {')==1 and base.count('class="wp-block-heading"')==2)
    # The first styled ordinary saved page requires no public Home/404.
    private=m.page(editor,'Guard first private styled heading','/private-heading',styled)
    pc=ctx(editor,private,['heading-design']);pr=preview(editor,private,pc)
    cs=pc['block_styles']['heading-design'];h.check('exact private Heading stylesheet digest/path',cs['version']==1 and h.digest(cs['bytes'].encode())==cs['sha256'] and cs['path']=='/assets/kern-heading-design-'+cs['sha256']+'.css')
    h.check('native styled first and inherited sibling exact preview',b'margin-bottom:0;' in pr and b'<h2 class="wp-block-heading">Second heading</h2>' in pr)
    h.status(viewer.request(C+'/'+private['id']+'/context?revision_id='+private['draft']['id']),403,'viewer private Heading context denied')
    h.status(viewer.request(C+'/'+private['id']+'/revisions/'+private['draft']['id']+'/preview',html=True),403,'viewer private Heading preview denied')
    h.status(visitor.request(private['path']),503,'no public release from private Heading')
    h.check('private Heading preview creates no ledger',h.result_json(publisher.request(P+'/latest'),200,'no private publication ledger') is None)
    h.status(editor.request('/assets/kern-heading-design-'+'0'*64+'.css'),404,'unapproved exact stylesheet hash denied')
    # Actual native fixtures and independent malformed/cross-block mutations.
    positive=['base','reset','textDefault','textBackground','backgroundBackground','backgroundText','bothColors','originalColors','partialMargin','partialPadding','linkedMargin','linkedPadding','styleBoth','allStyles','siblings','zeroString','native-controls-edited','native-controls-reset']
    for i,name in enumerate(positive):
        obj=m.page(editor,'Guard exact native Heading '+name,'/heading-fixture-'+str(i),fixture(name))
        h.check('native fixture persisted exactly '+name,obj['draft']['body']==fixture(name) and obj['published_revision_id'] is None)
    negatives={name:fixture(name) for name in ['arbitraryGradient','arbitrarySpacing','arbitraryTypography','emptySpacing','emptyStyle','group','rgbaUnsupported','unknownToken','zeroPreset','zeroPx']}
    # Paragraph's previously unsupported design subset is now explicitly
    # implemented. Reclassify only that actual native fixture, not malformed
    # Heading controls; its unselected draft remains independent of Heading.
    paragraph=m.page(editor,'Guard independently supported Paragraph','/paragraph-regression',fixture('paragraph'))
    h.check('previous Paragraph negative migrated to exact positive native fixture',paragraph['draft']['body']==fixture('paragraph') and paragraph['published_revision_id'] is None)
    reference=fixture('styleBoth')
    marker='margin-top:var(--wp--preset--spacing--1)'
    negatives.update({
      'mismatched CSS':reference.replace(marker,'margin-top:var(--wp--preset--spacing--2)'),
      'extra CSS declaration':reference.replace(marker,marker+';position:fixed'),
      'raw style URL':reference.replace(marker,'background-image:url(https://example.invalid/x)'),
      'unknown color class':reference.replace('has-background-color','has-unapproved-color'),
      'event attribute':reference.replace(' class="wp-block-heading',' onclick="alert(1)" class="wp-block-heading'),
      'unknown physical side':reference.replace('"top":"var:preset|spacing|1"','"inline":"var:preset|spacing|1"'),
      'negative raw value':reference.replace('var:preset|spacing|1','-1rem'),
      'malformed null':reference.replace('"textColor":"background"','"textColor":null'),
      'duplicate nested key':reference.replace('"top":"var:preset|spacing|1"','"top":"var:preset|spacing|1","top":"var:preset|spacing|1"'),
      'raw unstyled CSS':fixture('base').replace('class="wp-block-heading"','class="wp-block-heading" style="padding:1rem"')})
    for i,(name,body) in enumerate(negatives.items()):h.status(m.save_page(editor,'Guard rejected heading','/rejected-heading-'+str(i),body),422,'exact unsupported Heading '+name)
    layout=g.layout(designer,'part','header','0.1.0')
    h.status(designer.post(g.layout_path('part','header')+'/revisions',g.input_layout(layout,body=styled+'\n\n<!-- wp:kern/navigation /-->')),422,'Heading design denied in shared layout')
    h.check('denied layout draft unchanged',g.layout(designer,'part','header','0.1.0')['draft_revision_id']==layout['draft_revision_id'])
    # Historical plain release, exact selected style closure transitions.
    home=m.page(editor,'Guard Heading home','/',base);fallback=m.page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
    gallerypage=m.page(editor,'Guard Gallery-only','/gallery-only',base);mixed=m.page(editor,'Guard mixed heading/gallery','/mixed-style',base)
    initial=m.publish(publisher,[home,fallback,gallerypage,mixed],'0.1.0');old=m.snapshot(visitor);oldmf=m.release_manifest()
    styles(visitor,editor,anon,oldmf,[],{'/':[],'/404':[],'/gallery-only':[],'/mixed-style':[]})
    first=revise(editor,home,styled)
    h.check('unselected style draft leaves whole previous origin exact',g.hashes(m.snapshot(visitor))==g.hashes(old))
    h.status(visitor.request(cs['path']),404,'unselected Heading stylesheet never public')
    # Malformed save into existing page must retain exact immutable draft.
    h.status(g.revise(editor,first,body=negatives['mismatched CSS']),422,'malformed Heading revision denied')
    h.check('malformed attempted save preserves exact draft and whole live release',detail(editor,first['id'])['draft']==first['draft'] and g.hashes(m.snapshot(visitor))==g.hashes(old))
    selected=m.publish(publisher,[first]);one=m.snapshot(visitor);oneMf=m.release_manifest()
    headingOnly=styles(visitor,editor,anon,oneMf,['heading-design'],{'/':['heading-design'],'/404':[],'/gallery-only':[],'/mixed-style':[]})
    h.check('unstyled selected sibling routes byte-identical',all(one[p][3]==old[p][3] for p in ('/404','/gallery-only','/mixed-style')))
    h.check('existing theme stylesheet identity unchanged',oneMf['theme']['stylesheet']==oldmf['theme']['stylesheet'])
    context=ctx(editor,first,['heading-design']);h.check('authorized saved preview exactly equals selected public HTML',preview(editor,first,context)==one['/'][3])
    a=m.created(editor,'primary.png','Guard selected Gallery A');b=m.created(editor,'collision-a.png','Guard selected Gallery B');gallery=gal.exact_fixture('defaultTwo',a,b)
    gallerypage=revise(editor,gallerypage,gallery);mixed=revise(editor,mixed,styled+'\n\n'+gallery)
    both=m.publish(publisher,[gallerypage,mixed]);bothBytes=m.snapshot(visitor);bothMf=m.release_manifest()
    records=styles(visitor,editor,anon,bothMf,['gallery','heading-design'],{'/':['heading-design'],'/gallery-only':['gallery'],'/mixed-style':['gallery','heading-design'],'/404':[]})
    h.check('Heading-only CSS identity and existing route unchanged when Gallery selected',records['heading-design']==headingOnly['heading-design'] and bothBytes['/'][3]==one['/'][3] and bothBytes['/404'][3]==old['/404'][3])
    for item,keys in [(gallerypage,['gallery']),(mixed,['gallery','heading-design'])]:
        c=ctx(editor,item,keys);h.check('selected mixed per-page exact preview/public bytes',preview(editor,item,c)==bothBytes[item['path']][3])
    h.status(visitor.request(private['path']),404,'unselected first private Heading omitted')
    # Approved theme token upgrade: same stylesheet aliases depend on exact
    # selected theme version, not an ad-hoc editor token.
    imported=subprocess.run(['php','artisan','kern:theme:import','generic-add'],cwd=HERE.parent.parent,capture_output=True,text=True,timeout=30,check=False)
    assert imported.returncode==0,'disposable approved token-only theme import failed'
    h.check('installing new approved tokens does not activate theme',g.hashes(m.snapshot(visitor))==g.hashes(bothBytes))
    upgraded=m.publish(publisher,[],version='0.2.0');upMf=m.release_manifest();upBytes=m.snapshot(visitor)
    h.check('explicit upgrade retains all exact selected Heading/Gallery revisions and core CSS',upgraded['theme_version']=='0.2.0' and upgraded['published_revisions']==both['published_revisions'] and upMf['block_styles']==records and upMf['theme']['stylesheet']!=bothMf['theme']['stylesheet'])
    up=ctx(editor,mixed,['gallery','heading-design'],'0.2.0');h.check('upgraded token-only saved preview equals actual public',preview(editor,mixed,up)==upBytes['/mixed-style'][3])
    gal.rollback(publisher,both['release_id']);h.check('rollback recovers exact prior theme and assets after token upgrade',g.hashes(m.snapshot(visitor))==g.hashes(bothBytes))
    # Reset every selected styled Heading while Gallery stays selected.
    homeReset=revise(editor,first,base);mixedReset=revise(editor,mixed,gallery)
    noHeading=m.publish(publisher,[homeReset,mixedReset]);noHeadingBytes=m.snapshot(visitor);noHeadingMf=m.release_manifest()
    styles(visitor,editor,anon,noHeadingMf,['gallery'],{'/':[],'/gallery-only':['gallery'],'/mixed-style':['gallery'],'/404':[]})
    h.check('reset restores exact historical plain home and removes Heading stylesheet artifact',noHeadingBytes['/'][3]==old['/'][3] and records['heading-design']['path'] not in noHeadingMf['asset_sha256'])
    h.status(visitor.request(records['heading-design']['path']),404,'removed style asset no longer public')
    galleryReset=revise(editor,gallerypage,base);mixedPlain=revise(editor,mixedReset,base)
    m.publish(publisher,[galleryReset,mixedPlain]);plain=m.snapshot(visitor);plainMf=m.release_manifest()
    styles(visitor,editor,anon,plainMf,[],{'/':[],'/gallery-only':[],'/mixed-style':[],'/404':[]})
    h.check('both removed styles and raster artifacts absent, historical output exact',g.hashes(plain)==g.hashes(old) and not plainMf['media'])
    gal.rollback(publisher,both['release_id']);h.check('rollback restores exact mixed Heading+Gallery assets and route bytes',g.hashes(m.snapshot(visitor))==g.hashes(bothBytes))
    gal.rollback(publisher,initial['release_id']);h.check('historical plain rollback exact static output and no new styles',g.hashes(m.snapshot(visitor))==g.hashes(old) and 'block_styles' not in m.release_manifest())
    print(f'GUARD HEADING DESIGN HTTP SUMMARY {h.PASS} passed; zero raised failures.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD HEADING DESIGN HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
