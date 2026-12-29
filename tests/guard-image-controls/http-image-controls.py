#!/usr/bin/env python3
"""Second managed Image gate. Actual fresh normal core Laravel/PG + static origin."""
import importlib.util, os, pathlib, re, sys, uuid, time
from html.parser import HTMLParser
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_media',HERE.parent/'guard-media/http-media.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);h=m.h;g=m.g
C=m.C;P=m.P
FIXTURES=HERE.parent.parent/'contracts/fixtures'
SAMPLE='/media/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e.png'

def fixture(name,asset,alt=None):
    # Real pinned Gutenberg serializer bytes; substitute only actual asset
    # identity/path and per-use escaped alt, not invented control markup.
    raw=(FIXTURES/f'kern-image-control-{name}.html').read_text()
    raw=raw.replace('"id":42','"id":'+str(asset['id'])).replace('wp-image-42','wp-image-'+str(asset['id'])).replace(SAMPLE,asset['src'])
    if alt is not None:raw=raw.replace('A simple yellow kernel illustration',m.html.escape(alt,quote=True))
    assert asset['src'] in raw and f'wp-image-{asset["id"]}' in raw
    return raw
class Figures(HTMLParser):
    def __init__(self):super().__init__();self.rows=[];self.current=None;self.caption=False
    def handle_starttag(self,tag,attrs):
        if tag=='figure' and 'wp-block-image' in dict(attrs).get('class','').split():self.current={'figure':dict(attrs),'img':None,'caption':None};self.rows.append(self.current)
        if self.current and tag=='img':self.current['img']=dict(attrs)
        if self.current and tag=='figcaption':self.current['caption']='';self.caption=True
    def handle_endtag(self,tag):
        if tag=='figcaption':self.caption=False
        if tag=='figure':self.current=None
    def handle_data(self,raw):
        if self.current and self.caption:self.current['caption']+=raw
def figures(raw):
    parser=Figures();parser.feed(raw.decode());return parser.rows
def style(row):
    return dict(pair.split(':',1) for pair in row['img'].get('style','').split(';') if ':' in pair)
def check_public(raw,asset,expected):
    rows=[r for r in figures(raw) if r['img'] and r['img'].get('src')==asset['src']]
    h.check('exact public selected image use count',len(rows)==len(expected))
    for row,e in zip(rows,expected):
        h.check('public same asset exact per-use semantic alt/role',row['img'].get('alt')==e['alt'] and (row['img'].get('role')=='none')==e['decorative'])
        h.check('public exact caption text or no caption',row['caption']==e['caption'])
        for key,val in e['style'].items():h.check('public finite recomposed style '+key,style(row).get(key)==val)
        h.check('public style cannot introduce unspecified authored properties',set(style(row))==set(e['style']))
        expected_srcset=', '.join(r['path']+' '+str(r['width'])+'w' for r in asset['renditions'])+', '+asset['src']+' '+str(asset['width'])+'w'
        width=e['style'].get('width','auto')
        hint=min(1280,int(width[:-2])) if width.endswith('px') else 1280
        h.check('public intrinsic dimensions and exact selected responsive bytes/width hint',row['img'].get('width')==str(asset['width']) and row['img'].get('height')==str(asset['height']) and row['img'].get('srcset')==expected_srcset and row['img'].get('sizes')==f'(max-width: {hint}px) 100vw, {hint}px')

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    visitor=h.Session(public)
    a=m.created(editor,'primary.png','Guard second Image controls','Guard library default alt')
    private=m.created(editor,'private.png','Guard private unselected image')
    original=m.asset_bytes(editor,a);private_bytes=m.asset_bytes(editor,private)
    # Start with exact previous-slice native body, then explicit revision.
    home=m.page(editor,'Guard second Image home','/',m.image(a,'Guard before controls'))
    fallback=m.page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
    draft_only=m.page(editor,'Guard unpublished image','/guard-private-image',m.image(private,'Guard private'))
    prior=m.publish(publisher,[home,fallback],version='0.1.0');before=m.snapshot(visitor)
    # Independently verify every approved stock serializer fixture is
    # accepted exactly, including dormant focal and automatic resize reset.
    positives={}
    for name in ['caption','width','height','custom','cropWide','cropContain','square','widthCrop','dimAuto','reset','focalOnly','dec','bothAuto']:
        actual=fixture(name,a)
        d=m.page(editor,'Guard native fixture '+name,'/guard-fixture-'+name.lower(),actual)
        h.check('exact stock native control fixture persisted '+name,d['draft']['body']==actual and d['published_revision_id'] is None)
        positives[name]=d
    first=fixture('widthCrop',a,'Guard contextual alt with controls')
    second=fixture('dec',a)
    body=first+'\n\n'+second
    revised=h.result_json(g.revise(editor,home,body=body),201,'real canonical stock controls exact draft')
    h.check('same selected asset two distinct per-use canonical controls, no implicit publication',revised['draft']['body']==body and revised['published_revision_id']==home['draft']['id'] and g.hashes(m.snapshot(visitor))==g.hashes(before))
    invalid={
       'non-finite aspect':first.replace('"16/9"','"999/1"').replace('aspect-ratio:16/9','aspect-ratio:999/1'),
       'non-native square alias':second.replace('"aspectRatio":"1"','"aspectRatio":"1/1"').replace('aspect-ratio:1;','aspect-ratio:1/1;'),
       'non-pixel width':first.replace('320px','50vw'),
       'excess pixel width':first.replace('320px','4097px'),
       'negative pixel width':first.replace('320px','-1px'),
       'unsupported fit':first.replace('"cover"','"fill"').replace('object-fit:cover','object-fit:fill'),
       'focal false type':first.replace('0.335','true').replace('34% 67%','100% 67%'),
       'focal x outside range':first.replace('0.335','1.25').replace('34% 67%','125% 67%'),
       'focal mismatched serialized style':first.replace('34% 67%','35% 66%'),
       'authored style injection':first.replace('width:320px','background-image:url(https://guard-external.invalid/x);width:320px'),
       'extra CSS property':first.replace('width:320px','position:fixed;width:320px'),
       'img event attribute':first.replace('<img src=','<img onload="alert(1)" src='),
       'unexpected authored srcset':first.replace('<img src=','<img srcset="https://guard-external.invalid/x 1x" src='),
       'unsafe caption markup':first.replace('<strong>kernel</strong>','<script>alert(1)</script>'),
       'oversize caption':first.replace('A <strong>kernel</strong>.','X'*2001),
       'blank caption':first.replace('A <strong>kernel</strong>.',' '),
       'unsafe caption link':first.replace('<strong>kernel</strong>','<a href="javascript:alert(1)">kernel</a>'),
       'decorative caption':fixture('captionDec',a),
       'focal unknown key':first.replace('"y":0.665','"y":0.665,"other":0'),
       'cross-asset primary path':first.replace(a['src'],private['src']),
       'mismatched figure resize marker':first.replace(' is-resized',''),
       'unknown style attr':first.replace('"sizeSlug":"full"','"sizeSlug":"full","style":{"color":{"text":"red"}}'),
    }
    for label,bad in invalid.items():
        h.check('negative mutates exact stock fixture '+label,bad not in (first,second))
        h.status(g.revise(editor,revised,body=bad),422,'server rejects unsafe second-control canonical body '+label)
        current=h.read(editor,home['id']);h.check('rejected controls retain exact saved draft and live pointer',current['draft']['id']==revised['draft']['id'] and current['draft']['body']==body and current['published_revision_id']==home['draft']['id'])
    h.status(publisher.post(P,g.publication([home])),409,'stale pre-controls selection denied')
    h.check('all rejected/stale controls preserve exact old active origin',g.hashes(m.snapshot(visitor))==g.hashes(before))
    h.status(viewer.request(C+'/'+home['id']+'/revisions/'+revised['draft']['id']+'/preview',html=True),403,'viewer exact image control preview denied')
    expected=[{'alt':'Guard contextual alt with controls','decorative':False,'caption':'A kernel.','style':{'aspect-ratio':'16/9','object-fit':'cover','object-position':'34% 67%','width':'320px','height':'auto'}},
              {'alt':'','decorative':True,'caption':None,'style':{'aspect-ratio':'1','object-fit':'cover','object-position':'0% 100%'}}]
    preview=editor.request(C+'/'+home['id']+'/revisions/'+revised['draft']['id']+'/preview',html=True)
    h.status(preview,200,'authorized exact second-control preview');h.check('exact preview remains private/no-store','no-store' in preview[1].get('Cache-Control',''))
    check_public(preview[2],a,expected)
    selected=m.publish(publisher,[revised]);live=m.snapshot(visitor);manifest=m.release_manifest()
    check_public(live['/'][3],a,expected)
    h.check('changed image controls retain exactly same selected immutable asset closure',set(manifest['media'])==set(original))
    h.check('library default alt/identity unchanged by use controls',m.item(editor,a['id'])==a)
    m.check_public_asset(visitor,original)
    for p in set(private_bytes)|{'/guard-private-image'}:h.status(visitor.request(p,html=True),404,'unselected source/route stays private')
    # A valid local button to a nonexistent target exercises failed static
    # candidate after controls render. Old active release must survive.
    broken='<!-- wp:buttons -->\n<div class="wp-block-buttons"><!-- wp:button -->\n<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/guard-nonexistent">Guard unreachable</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons -->'
    # Existing actual theme guard uses the same finite local button grammar.
    failed_draft=h.result_json(g.revise(editor,revised,body=body+'\n\n'+broken),201,'valid draft with unresolved local destination')
    r=publisher.post(P,g.publication([failed_draft]));h.status(r,(422,200),'failed release returned durable receipt')
    import json
    receipt=json.loads(r[2]);h.check('known failed publication retains selected exact release',receipt.get('status')=='failed' and g.hashes(m.snapshot(visitor))==g.hashes(live))
    rolled=h.result_json(publisher.post('/api/v1/site/rollbacks',{'request_id':str(uuid.uuid4()),'release_id':prior['release_id']}),(200,202),'rollback prior pre-control image release')
    for _ in range(50):
        if rolled['status']!='pending':break
        time.sleep(.2);rolled=h.result_json(publisher.request(P+'/'+rolled['request_id']),200,'rollback status')
    h.check('rollback exactly restores pre-control selected public HTML/assets and leaves newer draft',rolled['status']=='published' and g.hashes(m.snapshot(visitor))==g.hashes(before) and h.read(editor,home['id'])['draft']['id']==failed_draft['draft']['id'])
    for name,d in positives.items():h.status(visitor.request(d['path'],html=True),404,'unselected stock control fixture remains private '+name)
    h.check('unselected private draft survives',h.read(editor,draft_only['id'])['draft']['id']==draft_only['draft']['id'])
    print(f'GUARD SECOND IMAGE HTTP SUMMARY {h.PASS} passed; zero raised failures. Actual native browser and outage separately.')
if __name__=='__main__':
    try: main()
    except Exception as e: print(f'GUARD SECOND IMAGE HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
