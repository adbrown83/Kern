#!/usr/bin/env python3
"""Actual fresh normal core Gallery API and independent selected static release."""
import importlib.util, json, os, pathlib, re, sys, time, uuid
from html.parser import HTMLParser
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_media',HERE.parent/'guard-media/http-media.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);h=m.h;g=m.g;P=m.P;C=m.C
F=HERE.parent.parent/'contracts/fixtures'
# Actual Quill browser-serialized Gallery envelope, with exact direct child
# blocks inserted instead of reconstructing the parent by hand. The fixed
# registered sample image identity is replaced using actual uploaded assets.
OPEN=re.compile(r'\A(<!-- wp:gallery(?: \{[^\n]*\})? -->\n<figure[^>]*>)(.*?)(</figure>\n<!-- /wp:gallery -->)\Z',re.S)
CHILD=re.compile(r'<!-- wp:image(?: \{[^\n]*\})? -->\n<figure.*?</figure>\n<!-- /wp:image -->',re.S)
SAMPLE='/media/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e.png'
SAMPLE_B='/media/2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1/2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1.png'
def exact_fixture(name,a,b):
    raw=(F/f'kern-gallery-{name}.html').read_text()
    # Use temporary markers to avoid ID replacement collisions if the
    # isolated registry receives a fixture's sample numeric identifier.
    return raw.replace('"id":42','"id":__FIRST__').replace('wp-image-42','wp-image-__FIRST__').replace('"id":77','"id":__SECOND__').replace('wp-image-77','wp-image-__SECOND__').replace('__FIRST__',str(a['id'])).replace('__SECOND__',str(b['id'])).replace(SAMPLE,a['src']).replace(SAMPLE_B,b['src'])
def image_variant(name,a,alt=None):
    raw=(F/f'kern-image-control-{name}.html').read_text()
    raw=raw.replace('"id":42','"id":'+str(a['id'])).replace('wp-image-42','wp-image-'+str(a['id'])).replace(SAMPLE,a['src'])
    if alt is not None:raw=raw.replace('A simple yellow kernel illustration',m.html.escape(alt,quote=True))
    assert a['src'] in raw
    return raw
def envelope(name,children):
    raw=(F/f'kern-gallery-{name}.html').read_text()
    block=OPEN.fullmatch(raw);assert block,'actual Gallery canonical envelope'
    body=block.group(2);matches=list(CHILD.finditer(body));assert matches,'actual native fixture has direct children'
    # Preserve exactly the stock first/last child wrapper whitespace and any
    # actual gallery-level caption; replace only the ordered child contents.
    middle='\n\n'.join(children)
    if len(matches)>1:middle=body[matches[0].end():matches[1].start()].join(children)
    return block.group(1)+body[:matches[0].start()]+middle+body[matches[-1].end():]+block.group(3)
class Gallery(HTMLParser):
    def __init__(self):super().__init__();self.galleries=[];self.stack=[];self.caption=None
    def handle_starttag(self,tag,attrs):
        x=dict(attrs)
        if tag=='figure':
            cls=x.get('class','').split()
            if 'wp-block-gallery' in cls:self.galleries.append({'attrs':x,'children':[],'caption':None});self.stack.append(self.galleries[-1])
            elif self.stack and 'wp-block-image' in cls:
                row={'attrs':x,'img':None,'caption':None};self.galleries[-1]['children'].append(row);self.stack.append(row)
            elif self.stack:self.stack.append(None)
        if self.stack and self.stack[-1] is not None:
            if tag=='img' and 'img' in self.stack[-1]:self.stack[-1]['img']=x
            if tag=='figcaption':self.caption=self.stack[-1];self.caption['caption']=''
    def handle_endtag(self,tag):
        if tag=='figcaption':self.caption=None
        if tag=='figure' and self.stack:self.stack.pop()
    def handle_data(self,data):
        if self.caption is not None:self.caption['caption']+=data
def verify(raw,expected,caption=None):
    r=Gallery();r.feed(raw.decode())
    h.check('exact selected canonical Gallery count',len(r.galleries)==1)
    gallery=r.galleries[0]
    h.check('public exact authored Gallery caption',gallery['caption']==caption)
    h.check('public exact ordered direct images',len(gallery['children'])==len(expected))
    for child,e in zip(gallery['children'],expected):
        a=e['asset'];img=child['img'];h.check('actual selected ordered registered identity',img is not None and img.get('src')==a['src'] and img.get('class')=='wp-image-'+str(a['id']))
        h.check('actual per-use contextual alt and decorative role',img.get('alt')==e['alt'] and (img.get('role')=='none')==e.get('decorative',False))
        h.check('actual per-child caption exact',child['caption']==e.get('caption'))
        srcset=', '.join(x['path']+' '+str(x['width'])+'w' for x in a['renditions'])+', '+a['src']+' '+str(a['width'])+'w'
        if a['renditions']:h.check('public exact approved responsive source list',img.get('srcset')==srcset)
        for key,value in e.get('styles',{}).items():h.check('selected per-child style '+key,dict(pair.split(':',1) for pair in img.get('style','').split(';') if ':' in pair).get(key)==value)
    return gallery

def gallery_css(visitor,editor,anon,manifest,home_html,plain_html,preview=None):
    record=manifest.get('block_styles',{}).get('gallery')
    h.check('exact public manifest has only frozen Gallery stylesheet identity',isinstance(record,dict) and set(record)=={'version','sha256','path'} and record['version']==1 and re.fullmatch(r'[a-f0-9]{64}',record['sha256']) is not None and record['path']=='/assets/kern-gallery-'+record['sha256']+'.css')
    path=record['path'];result=visitor.request(path)
    h.status(result,200,'selected separate public Gallery stylesheet')
    h.check('public approved CSS exact byte SHA, MIME and mapped artifact',h.digest(result[2])==record['sha256'] and result[1].get('Content-Type','').split(';')[0]=='text/css' and manifest['asset_sha256'][path]==record['sha256'])
    h.check('Gallery CSS linked before approved theme and only on selected Gallery page',path.encode() in home_html and home_html.index(path.encode())<home_html.index(b'/assets/theme-') and path.encode() not in plain_html)
    r=editor.request(path);h.status(r,200,'authorized exact frozen Gallery stylesheet')
    h.check('authorized preview CSS bytes identical to public frozen artifact',r[2]==result[2] and r[1].get('Content-Type','').split(';')[0]=='text/css')
    h.status(anon.request(path,html=True),(302,401,403),'unauthenticated admin CSS denied')
    invalid='/assets/kern-gallery-'+'0'*64+'.css'
    h.status(editor.request(invalid),404,'admin rejects unapproved stylesheet identity')
    h.status(visitor.request(invalid),404,'public rejects unselected stylesheet identity')
    if preview is not None:h.check('exact authorized Gallery preview links approved CSS before theme',path.encode() in preview and preview.index(path.encode())<preview.index(b'/assets/theme-'))
    return record
def rollback(publisher,release):
    r=h.result_json(publisher.post('/api/v1/site/rollbacks',{'request_id':str(uuid.uuid4()),'release_id':release}),(200,202),'historical Gallery rollback')
    for _ in range(50):
        if r['status']!='pending':break
        time.sleep(.2);r=h.result_json(publisher.request(P+'/'+r['request_id']),200,'rollback status')
    h.check('actual historical Gallery rollback activated',r['status']=='published')
    return r

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    designer=h.Session(admin).login('layout-admin@kern.test',os.environ['GUARD_LAYOUT_ADMIN_PASSWORD'])
    visitor=h.Session(public);anon=h.Session(admin)
    a=m.created(editor,'primary.png','Guard first shared Gallery image','Guard initial library alt')
    b=m.created(editor,'collision-a.png','Guard other Gallery image')
    private=m.created(editor,'private.png','Guard private withheld image')
    ab=m.asset_bytes(editor,a);bb=m.asset_bytes(editor,b);pb=m.asset_bytes(editor,private)
    first=image_variant('widthCrop',a,'Guard first contextual Gallery alt')
    second=image_variant('dec',a)
    other=image_variant('cropContain',b,'Guard different image alt')
    body=envelope('threeRepeat',[first,other,second])
    # Real fresh core regression: private first Gallery page must have exact
    # context/stylesheet and preview before required Home/404 even exist.
    first_private=m.page(editor,'Guard first private Gallery','/first-private-gallery',body)
    ctxpath=C+'/'+first_private['id']+'/context?revision_id='+first_private['draft']['id']
    previewpath=C+'/'+first_private['id']+'/revisions/'+first_private['draft']['id']+'/preview'
    fresh=h.result_json(editor.request(ctxpath),200,'first ordinary Gallery draft context before Home and fallback')
    record=fresh['context']['block_styles']['gallery'];csspath=record['path']
    h.check('first private exact Gallery stylesheet verified',record['version']==1 and csspath=='/assets/kern-gallery-'+record['sha256']+'.css' and h.digest(record['bytes'].encode())==record['sha256'])
    preview=editor.request(previewpath,html=True);h.status(preview,200,'first private Gallery saved preview before Home and fallback')
    h.check('first private preview exact approved CSS and body, no-store',csspath.encode() in preview[2] and preview[2].index(csspath.encode())<preview[2].index(b'/assets/theme-') and b'Guard first contextual Gallery alt' in preview[2] and 'no-store' in preview[1].get('Cache-Control',''))
    r=editor.request(csspath);h.status(r,200,'first private Gallery stylesheet authorized exact bytes')
    h.check('first private context/style response identical',r[2]==record['bytes'].encode())
    h.status(viewer.request(ctxpath),403,'first private Gallery viewer context denied')
    h.status(viewer.request(previewpath,html=True),403,'first private Gallery viewer preview denied')
    h.status(visitor.request('/first-private-gallery'),503,'first private Gallery no active public release')
    h.check('first private Gallery context/preview does not create publication request',h.result_json(publisher.request(P+'/latest'),200,'fresh publication ledger') is None)
    plain=m.page(editor,'Guard Gallery home','/',g.paragraph('Guard plain historical page'))
    fallback=m.page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
    draft=m.page(editor,'Guard private omitted Gallery image','/guard-private-gallery',m.image(private,'Guard withheld'))
    baseline=m.publish(publisher,[plain,fallback],version='0.1.0');baseline_bytes=m.snapshot(visitor);base_manifest=m.release_manifest()
    h.status(visitor.request('/first-private-gallery'),404,'first private Gallery omitted from later explicit public release')
    h.check('historical no-Gallery release has no gallery style metadata/artifact/link','block_styles' not in base_manifest and not any('kern-gallery-' in p for p in base_manifest['asset_sha256']) and b'kern-gallery-' not in baseline_bytes['/'][3])
    plain_live=h.read(editor,plain['id'])
    home=h.result_json(g.revise(editor,plain_live,body=body),201,'exact first Gallery draft after plain historical release')
    h.check('unselected Gallery draft cannot activate style artifact or change old static bytes',g.hashes(m.snapshot(visitor))==g.hashes(baseline_bytes) and 'block_styles' not in m.release_manifest())
    initial=m.publish(publisher,[home]);before=m.snapshot(visitor);mf=m.release_manifest()
    css=gallery_css(visitor,editor,anon,mf,before['/'][3],before['/404'][3]);h.check('historical prior release omitted future Gallery stylesheet path',css['path'] not in base_manifest['asset_sha256'])
    exp=[{'asset':a,'alt':'Guard first contextual Gallery alt','caption':'A kernel.','styles':{'object-fit':'cover','object-position':'34% 67%'}},
         {'asset':b,'alt':'Guard different image alt','styles':{'object-fit':'contain','object-position':'75% 25%'}},
         {'asset':a,'alt':'','decorative':True,'styles':{'object-fit':'cover','object-position':'0% 100%'}}]
    verify(before['/'][3],exp,'Gallery caption.')
    h.check('repeated asset closure deduplicates immutable original and approved companions',set(mf['media'])==set(ab)|set(bb))
    m.check_public_asset(visitor,{**ab,**bb})
    for p in set(pb)|{'/guard-private-gallery'}:h.status(visitor.request(p),404,'unselected private route/image omitted')
    # Exact native positive variants from Quill's actual pinned serializer.
    positives={}
    for name in ['defaultTwo','columnsTwo','threeRepeat','cropPosition','explicitFlex','outsideCaption']:
        actual=exact_fixture(name,a,b)
        record=m.page(editor,'Guard actual native Gallery '+name,'/guard-gallery-fixture-'+name.lower(),actual)
        h.check('exact native Gallery fixture saved '+name,record['draft']['body']==actual and record['published_revision_id'] is None);positives[name]=record
    max_body=envelope('columnsTwo',[first]*12).replace('"columns":2','"columns":8').replace('columns-2','columns-8')
    max_page=m.page(editor,'Guard maximum Gallery boundary','/guard-gallery-max',max_body)
    h.check('approved twelve occurrences and eight columns accepted at exact boundary',max_page['draft']['body']==max_body);positives['max']=max_page
    negatives={
       **{'native disallowed '+n:exact_fixture(n,a,b) for n in ['defaultStock','grid','random','dynamic']},
       'too many direct images':envelope('columnsTwo',[first]*13),
       'zero columns':body.replace('"columns":2','"columns":0').replace('columns-2','columns-0'),
       'too many columns':body.replace('"columns":2','"columns":9').replace('columns-2','columns-9'),
       'mismatched columns class':body.replace('columns-2','columns-3'),
       'invalid crop type':body.replace('"imageCrop":false','"imageCrop":"false"'),
       'invalid crop class':body.replace('columns-2','columns-2 is-cropped'),
       'unsupported parent link':body.replace('"linkTo":"none"','"linkTo":"media"'),
       'unsupported parent size':body.replace('"sizeSlug":"full"','"sizeSlug":"thumbnail"',1),
       'unsupported caption overlay':body.replace('"captionPosition":"outside"','"captionPosition":"overlay"'),
       'unsafe Gallery caption':body.replace('Gallery <strong>caption</strong>.','<script>alert(1)</script>'),
       'oversize Gallery caption':body.replace('Gallery <strong>caption</strong>.','X'*2001),
       'arbitrary parent style':body.replace('<figure class="wp-block-gallery','<figure style="position:fixed" class="wp-block-gallery',1),
       'unexpected paragraph child':envelope('defaultTwo',[first,g.paragraph('Guard invalid Gallery child'),other]),
       'nested gallery':envelope('defaultTwo',[first,envelope('defaultTwo',[first,other]),other]),
       'empty gallery':envelope('defaultTwo',[]),
       'unsafe child remote path':body.replace(a['src'],'https://guard-external.invalid/image.png'),
       'child wrong asset path':body.replace(b['src'],private['src']),
       'child wrong asset ID':body.replace('"id":'+str(b['id']),'"id":'+str(private['id'])).replace('wp-image-'+str(b['id']),'wp-image-'+str(private['id'])),
       'unregistered legacy image':body.replace(a['src'],'/fixtures/kern-sample.png'),
       'unsafe child CSS':body.replace('width:320px','width:320px;position:fixed'),
       'unsafe child caption markup':body.replace('<strong>kernel</strong>','<script>alert(1)</script>'),
       'arbitrary extra figure class':body.replace('has-nested-images','has-nested-images rogue'),
       'arbitrary parent event attr':body.replace('<figure class="wp-block-gallery','<figure onload="alert(1)" class="wp-block-gallery',1),
       'orphan nonblock child':body.replace('<!-- /wp:gallery -->','<script>alert(1)</script><!-- /wp:gallery -->'),
    }
    current=h.read(editor,home['id'])
    for label,bad in negatives.items():
        h.check('negative mutates exact stored Gallery fixture '+label,bad!=body)
        h.status(g.revise(editor,current,body=bad),422,'actual rejects unsafe Gallery '+label)
        after=h.read(editor,home['id']);h.check('failed Gallery save retains exact saved/live state',after['draft']['id']==home['draft']['id'] and after['draft']['body']==body and after['published_revision_id']==home['draft']['id'])
    header=g.layout(designer,'part','header','0.1.0')
    badLayout=g.input_layout(header,body=body+'\n\n<!-- wp:kern/navigation /-->')
    h.status(designer.post(g.layout_path('part','header')+'/revisions',badLayout),422,'managed Gallery denied in shared layout')
    h.check('denied layout retains exact draft',g.layout(designer,'part','header','0.1.0')['draft_revision_id']==header['draft_revision_id'])
    # Reorder, remove one other asset and include a distinct repeat, keeping
    # shared underlying metadata unchanged and explicit selection only.
    nextbody=envelope('threeRepeat',[second,first])
    revised=h.result_json(g.revise(editor,current,body=nextbody),201,'new exact ordered Gallery revision')
    h.check('unordered or new Gallery revision never implicitly publishes',revised['draft']['body']==nextbody and revised['published_revision_id']==home['draft']['id'] and g.hashes(m.snapshot(visitor))==g.hashes(before))
    h.status(publisher.post(P,g.publication([home])),409,'stale Gallery selection denied')
    preview=editor.request(C+'/'+home['id']+'/revisions/'+revised['draft']['id']+'/preview',html=True);h.status(preview,200,'authorized exact Gallery preview')
    h.check('private no-store Gallery preview','no-store' in preview[1].get('Cache-Control',''));verify(preview[2],[exp[2],exp[0]],'Gallery caption.')
    h.status(viewer.request(C+'/'+home['id']+'/revisions/'+revised['draft']['id']+'/preview',html=True),403,'viewer exact Gallery preview denied')
    gallery_css(visitor,editor,anon,mf,before['/'][3],before['/404'][3],preview[2])
    selected=m.publish(publisher,[revised]);now=m.snapshot(visitor);verify(now['/'][3],[exp[2],exp[0]],'Gallery caption.')
    h.check('explicit selected updated Gallery exact retained asset map',set(m.release_manifest()['media'])==set(ab))
    for p in set(bb)|set(pb):h.status(visitor.request(p),404,'removed or private asset omitted from current selected release')
    h.check('same original asset library metadata unchanged by repeated uses and removal',m.item(editor,a['id'])==a and m.item(editor,b['id'])==b)
    # Existing validated local button grammar: unresolved route makes a
    # durable failed release distinct from an invalid-body save.
    dangling='<!-- wp:buttons --><div class="wp-block-buttons"><!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/guard-gallery-missing-target">Missing synthetic target</a></div><!-- /wp:button --></div><!-- /wp:buttons -->'
    bad=h.result_json(g.revise(editor,revised,body=nextbody+'\n\n'+dangling),201,'valid draft with missing public route')
    req=g.publication([bad]);fail=h.result_json(publisher.post(P,req),422,'actual full Gallery candidate unresolved route fails')
    h.check('durable failed Gallery publication retains exact prior active public bytes',fail['status']=='failed' and fail['request_id']==req['request_id'] and g.hashes(m.snapshot(visitor))==g.hashes(now))
    # Explicitly remove all Gallery uses and publish ordinary content again.
    # Prior releases and frozen stylesheet identity must remain recoverable.
    removed=h.result_json(g.revise(editor,bad,body=g.paragraph('Guard Gallery removed')),201,'exact plain revision removes all Gallery occurrences')
    m.publish(publisher,[removed]);without=m.snapshot(visitor);without_manifest=m.release_manifest()
    h.check('selected non-Gallery release omits Gallery stylesheet metadata/artifact/link','block_styles' not in without_manifest and css['path'] not in without_manifest['asset_sha256'] and b'kern-gallery-' not in without['/'][3])
    h.status(visitor.request(css['path']),404,'removed Gallery stylesheet disappears from active static origin')
    for path in set(ab)|set(bb):h.status(visitor.request(path),404,'removed Gallery raster assets disappear')
    rollback(publisher,initial['release_id'])
    h.check('historical Gallery order, immutable raster closure, HTML and stylesheet bytes restored',g.hashes(m.snapshot(visitor))==g.hashes(before) and m.release_manifest()['media']==mf['media'] and m.release_manifest()['block_styles']==mf['block_styles'])
    rollback(publisher,baseline['release_id'])
    h.check('pre-Gallery historical release exactly restored with no retroactive CSS',g.hashes(m.snapshot(visitor))==g.hashes(baseline_bytes) and 'block_styles' not in m.release_manifest())
    h.status(visitor.request(css['path']),404,'historical no-Gallery release still has no Gallery stylesheet')
    rollback(publisher,initial['release_id'])
    h.check('explicit restore of historical Gallery again reproduces exact frozen CSS/assets',g.hashes(m.snapshot(visitor))==g.hashes(before) and m.release_manifest()['block_styles']==mf['block_styles'])
    for name,r in positives.items():h.status(visitor.request(r['path'],html=True),404,'unselected exact native Gallery fixture remains private '+name)
    h.check('newer private Gallery removal draft survives historical rollbacks',h.read(editor,home['id'])['draft']['id']==removed['draft']['id'] and h.read(editor,draft['id'])['draft']['id']==draft['draft']['id'])
    print(f'GUARD GALLERY HTTP SUMMARY {h.PASS} passed; zero raised failures. Actual native browser and outage separately.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD GALLERY HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
