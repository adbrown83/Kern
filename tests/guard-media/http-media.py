#!/usr/bin/env python3
"""Actual normal core-only B2a media API and v3 static release acceptance.
Fresh local isolated synthetic runtime only. No network except owned origins.
"""
import html, importlib.util, json, os, pathlib, re, struct, sys, time, uuid
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.request import Request
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_theme',HERE.parent/'guard-phase2b/http-theme.py')
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g);h=g.h
M='/api/v1/media';C='/api/v1/content';P='/api/v1/site/publications'
EXT={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}
FIX=pathlib.Path(os.environ['GUARD_MEDIA_FIXTURE_ROOT']).resolve(strict=True)

class Images(HTMLParser):
    def __init__(self):super().__init__();self.img=[]
    def handle_starttag(self,tag,attrs):
        if tag=='img':self.img.append(dict(attrs))
def pictures(raw):
    r=Images();r.feed(raw.decode('utf-8'));return r.img

def upload(s,name,title=None,alt='Guard default alt',mime='image/png',csrf=True,filename=None):
    file=FIX/name; raw=file.read_bytes(); boundary='KernGuard'+uuid.uuid4().hex
    fields={'title':title or name,'default_alt':alt}
    parts=[]
    for k,v in fields.items():
        parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n').encode())
    parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename or name}"\r\nContent-Type: {mime}\r\n\r\n').encode()+raw+b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    headers={'Accept':'application/json','Content-Type':'multipart/form-data; boundary='+boundary}
    if csrf and s.csrf:headers.update(s.csrf)
    req=Request(s.base+M,data=b''.join(parts),method='POST',headers=headers)
    try:r=s.opener.open(req,timeout=120)
    except HTTPError as e:r=e
    with r:return r.status,r.headers,r.read()

def created(s,name,title,alt='Guard default alt',mime='image/png'):
    return h.result_json(upload(s,name,title,alt,mime),201,'actual raster upload '+name)

def library(s,query=''):
    return h.result_json(s.request(M+('?' + query if query else '')),200,'authorized media list')

def item(s,id):
    return h.result_json(s.request(M+'/'+str(id)),200,'authorized exact media detail')

def record(asset):
    return [dict(path=asset['src'],width=asset['width'],height=asset['height'],mime=asset['mime'],sha256=asset['original_sha256'])]+asset['renditions']

def asset_bytes(s,a):
    out={}; expect=[w for w in (320,768,1280) if w<a['width']]
    h.check('actual approved rendition widths exactly bounded no upscale',[r['width'] for r in a['renditions']]==expect)
    for r in record(a):
        p=r['path'];h.check('exact media namespace keyed by original and byte SHA',p==f"/media/{a['original_sha256']}/{r['sha256']}.{EXT[r['mime']]}")
        result=s.request(p,html=True);h.status(result,200,'authorized same-origin exact raster bytes')
        status,headers,raw=result;h.check('media MIME, nosniff, exact byte hash and length',headers.get('Content-Type')==r['mime'] and headers.get('X-Content-Type-Options')=='nosniff' and headers.get('Content-Length')==str(len(raw)) and h.digest(raw)==r['sha256'])
        h.check('private raster cache and document sandbox','no-store' in headers.get('Cache-Control','') and 'private' in headers.get('Cache-Control','') and "default-src 'none'" in headers.get('Content-Security-Policy',''))
        h.check('rendition proportional intrinsic dimensions',abs(r['height']-round(a['height']*r['width']/a['width']))<=1)
        if r['mime']=='image/png':
            h.check('PNG normalized dimensions and marker absent',raw[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',raw[16:24])==(r['width'],r['height']) and b'GUARD SYNTHETIC PRIVATE COMMENT' not in raw)
        elif r['mime']=='image/jpeg':h.check('JPEG normalized signature and EXIF absent',raw.startswith(b'\xff\xd8') and raw.endswith(b'\xff\xd9') and b'Exif\x00\x00' not in raw)
        else:h.check('WebP normalized RIFF static signature',raw.startswith(b'RIFF') and raw[8:12]==b'WEBP' and b'ANIM' not in raw)
        out[p]=(r,raw)
    return out

def image(a,alt=None,decorative=False,src=None,id=None):
    ident=a['id'] if id is None else id;path=a['src'] if src is None else src
    attrs={'id':ident,'sizeSlug':'full'}
    if decorative:attrs['isDecorative']=True
    else:attrs['linkDestination']='none'
    alt='' if decorative else (alt if alt is not None else 'A meaningful synthetic image')
    role=' role="none"' if decorative else ''
    encoded=json.dumps(attrs,separators=(',',':'))
    return f'<!-- wp:image {encoded} -->\n<figure class="wp-block-image size-full"><img src="{html.escape(path,quote=True)}" alt="{html.escape(alt,quote=True)}" class="wp-image-{ident}"{role}/></figure>\n<!-- /wp:image -->'

def save_page(s,title,path,body):
    payload={'type':'page','title':title,'path':path,'fields':{},'body':body,'contract_version':1}
    if path=='/404':payload['seo']={'noindex':True}
    return s.post(C,payload)
def page(s,title,path,body):
    return h.result_json(save_page(s,title,path,body),201,'actual immutable page draft '+path)
def publish(s,chosen=(),version=None):
    return g.post_live(s,chosen,version=version)
def release_manifest():
    return g.manifest(os.environ['KERN_RELEASE_ROOT'])
def snapshot(visitor):
    m=release_manifest(); paths=set(m['routes'])|set(m['redirects'])|set(m['asset_sha256'])|{'/manifest.json','/robots.txt','/sitemap.xml'}
    out={}
    for p in sorted(paths):
        status,head,body=visitor.request(p,html=True)
        if p in m['routes']:expected=m['routes'][p]['status']
        elif p in m['redirects']:expected=301
        elif p=='/manifest.json':expected=404
        else:expected=200
        h.check('independent static route/status '+p,status==expected)
        out[p]=(status,head.get('Location'),h.digest(body),body)
    return out
def check_public_asset(visitor,assets):
    for p,(r,raw) in assets.items():
        status,headers,body=visitor.request(p)
        h.check('selected immutable public raster exact MIME/bytes',status==200 and headers.get('Content-Type').split(';')[0]==r['mime'] and body==raw)
        st,head,empty=visitor.request(p,'HEAD')
        h.check('actual static raster HEAD has exact MIME and empty body',st==200 and head.get('Content-Type').split(';')[0]==r['mime'] and empty==b'')
def inspect_image(raw,asset,alt,decorative):
    found=[i for i in pictures(raw) if i.get('src')==asset['src'] and i.get('alt')==alt and (i.get('role')=='none')==decorative]
    h.check('public specific per-use contextual alt/role exact',len(found)==1)
    im=found[0];h.check('public intrinsic width and height exact',im.get('width')==str(asset['width']) and im.get('height')==str(asset['height']))
    if asset['renditions']:
        expected=', '.join(r['path']+' '+str(r['width'])+'w' for r in asset['renditions'])+', '+asset['src']+' '+str(asset['width'])+'w'
        h.check('public responsive srcset exact selected approved renditions',im.get('srcset')==expected and im.get('sizes')=='(max-width: 1280px) 100vw, 1280px')

def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    designer=h.Session(admin).login('layout-admin@kern.test',os.environ['GUARD_LAYOUT_ADMIN_PASSWORD'])
    visitor=h.Session(public);anon=h.Session(admin)
    fresh=library(editor);h.check('genuine normal install media empty and editor upload authority',fresh['items']==[] and fresh['pagination']['total']==0 and fresh['capabilities']=={'can_upload':True,'can_retire':False})
    h.check('default list discloses exact hard upload limits',fresh['limits']=={'max_upload_bytes':8388608,'max_dimension':4096,'max_pixels':16777216})
    h.check('publisher has retire authority',library(publisher)['capabilities']=={'can_upload':True,'can_retire':True})
    h.status(viewer.request(M),403,'viewer media list denied');h.status(anon.request(M),(401,403),'anonymous media list denied')
    h.status(upload(viewer,'primary.png'),403,'viewer upload denied')
    h.status(upload(editor,'primary.png',csrf=False),419,'missing CSRF upload denied')
    a=created(editor,'primary.png','Guard primary striped % _ asset','Guard suggested default alt')
    h.check('primary asset exact source dimensions and direct DTO',a['width']==1440 and a['height']==960 and a['mime']=='image/png' and isinstance(a['id'],int) and a['retired'] is False)
    original=asset_bytes(editor,a)
    d=h.result_json(upload(editor,'duplicate.png','Attempted overwrite','Attempted alt overwrite'),200,'normalized duplicate')
    h.check('different uploaded metadata same normalized identity, title/alt unchanged',d['id']==a['id'] and d['original_sha256']==a['original_sha256'] and d['title']==a['title'] and d['default_alt']==a['default_alt'] and d['renditions']==a['renditions'])
    a2=created(editor,'collision-a.png','Guard collision A');b2=created(editor,'collision-b.png','Guard collision B')
    a2bytes=asset_bytes(editor,a2);b2bytes=asset_bytes(editor,b2)
    ar=next(r for r in a2['renditions'] if r['width']==320);br=next(r for r in b2['renditions'] if r['width']==320)
    h.check('distinct original identity with identical companion bytes remains exact namespace',a2['id']!=b2['id'] and a2['original_sha256']!=b2['original_sha256'] and ar['sha256']==br['sha256'] and ar['path']!=br['path'])
    h.status(editor.request(f"/media/{a2['original_sha256']}/{b2['original_sha256']}.png"),404,'wrong membership path denies other original bytes')
    private=created(editor,'private.png','Guard private unpublished asset');privateBytes=asset_bytes(editor,private)
    photo=created(editor,'photo.jpg','Guard synthetic JPEG',mime='image/jpeg')
    webp=created(editor,'static.webp','Guard synthetic WebP',mime='image/webp')
    asset_bytes(editor,photo);asset_bytes(editor,webp)
    h.check('genuine static JPEG and WebP dimensions',photo['mime']=='image/jpeg' and webp['mime']=='image/webp' and (photo['width'],photo['height'])==(8,6) and (webp['width'],webp['height'])==(8,6))
    boundary=created(editor,'valid-boundary.png','Guard valid 4096 width')
    h.check('valid dimension boundary accepted',boundary['width']==4096 and boundary['height']==1)
    for n in range(1,5):created(editor,f'pager-{n:02}.png',f'Guard paging asset {n:02}')
    # Exactly twelve upload requests on this actor (including duplicate).
    # Missing CSRF rejected before throttling. Either 429 or exact quota result
    # is explicitly measured, never change safety throttles for the test.
    h.status(upload(editor,'pager-05.png','Guard rejected throttled upload'),429,'13th actual editor upload throttled')
    allmedia=library(editor,'status=all');h.check('actual throttled upload left exact library count',allmedia['pagination']['total']==11)
    page1=library(editor,'per_page=10&page=1');page2=library(editor,'per_page=10&page=2')
    h.check('deterministic server paging exact all identities',len(page1['items'])==10 and len(page2['items'])==1 and page1['pagination']['total']==11 and len({x['id'] for x in page1['items']+page2['items']})==11)
    q=library(editor,'q=%25%20_');h.check('literal percent/underscore search no wildcard expansion',[x['id'] for x in q['items']]==[a['id']])
    h.status(viewer.request(M+'/'+str(a['id'])),403,'viewer exact media detail denied')
    h.status(anon.request(a['src'],html=True),(302,401,403),'anonymous private raster denied')
    h.status(viewer.request(a['src'],html=True),403,'viewer private raster denied')
    h.check('direct media detail returns original immutable DTO',item(editor,a['id'])==a)
    for name,mime in [('malformed.png','image/png'),('html.png','image/png'),('svg.svg','image/svg+xml'),('animated.gif','image/gif'),('animated.webp','image/webp'),('apng.png','image/png'),('oversize-dimension.png','image/png'),('too-large.png','image/png')]:
        h.status(upload(publisher,name,'Guard rejected '+name,mime=mime),(413,422),'actual unsafe or bounded raster rejection '+name)
    h.check('invalid actual upload requests leave library unchanged',library(publisher,'status=all')['pagination']['total']==11)
    h.status(editor.post(M+'/'+str(a['id'])+'/retire',{}),403,'ordinary editor cannot retire')
    # Exercise backend canonical grammar independently of actual browser.
    canonical=image(a,'Guard informative first use')+'\n\n'+image(a,decorative=True)+'\n\n'+image(a,'')
    negatives={
       'missing alt attribute':image(a,'').replace(' alt=""',''),
       'nonempty whitespace-only alt':image(a,'   '),
       'nonvisible informative alt':image(a,'\u200b\u00a0'),
       'unknown numeric ID':image(a,'Guard alt',id=9007199254740990),
       'wrong original ID':image(a,'Guard alt',id=b2['id']),
       'rendition not primary':image(a,'Guard alt',src=a['renditions'][0]['path']),
       'wrong original membership':image(a,'Guard alt',src=f"/media/{a['original_sha256']}/{private['original_sha256']}.png"),
       'external URL':image(a,'Guard alt',src='https://example.invalid/unapproved.png'),
       'decorative role mismatch':image(a,decorative=True).replace(' role="none"',''),
       'decorative nonempty alt':image(a,decorative=True).replace('alt=""','alt="Guard invalid"'),
       'faux focal CSS':image(a,'Guard alt').replace('class="wp-image-', 'style="object-position:50% 50%" class="wp-image-'),
       'caption unsupported':image(a,'Guard alt').replace('</figure>','<figcaption>Guard caption</figcaption></figure>'),
       'linked image unsupported':image(a,'Guard alt').replace('"linkDestination":"none"','"linkDestination":"media"'),
    }
    for i,(label,body) in enumerate(negatives.items()):
        h.status(save_page(editor,'Guard rejected media','/guard-media-reject-'+str(i),body),422,'canonical media negative '+label)
    header=g.layout(designer,'part','header','0.1.0')
    badLayout=g.input_layout(header,body=image(a,'Uploaded image not allowed in shared layout')+'\n\n<!-- wp:kern/navigation /-->')
    h.status(designer.post(g.layout_path('part','header')+'/revisions',badLayout),422,'registered uploaded image denied in shared layout first slice')
    h.check('denied shared layout leaves existing draft unchanged',g.layout(designer,'part','header','0.1.0')['draft_revision_id']==header['draft_revision_id'])
    home=page(editor,'Guard media home','/',canonical)
    h.check('canonical empty normal-image alt saves exact source without inferred decorative flag',home['draft']['body']==canonical and canonical.count('isDecorative')==1)
    fallback=page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
    unpublished=page(editor,'Guard unpublished asset','/guard-private-media',image(private,'Guard unpublished use'))
    path=C+'/'+home['id']+'/revisions/'+home['draft']['id']+'/preview'
    preview=editor.request(path,html=True);h.status(preview,200,'authorized exact saved managed-media preview')
    h.check('authorized preview private/no-store and image per-use semantics','no-store' in preview[1].get('Cache-Control',''));inspect_image(preview[2],a,'Guard informative first use',False);inspect_image(preview[2],a,'',True);inspect_image(preview[2],a,'',False)
    h.status(viewer.request(path,html=True),403,'viewer managed media preview denied')
    first=publish(publisher,[home,fallback],version='0.1.0');old=snapshot(visitor);mf=release_manifest()
    h.check('normal release exact chosen image asset and only companions',mf['snapshot_schema_version']==3 and set(mf['media'])==set(original))
    inspect_image(old['/'][3],a,'Guard informative first use',False);inspect_image(old['/'][3],a,'',True);inspect_image(old['/'][3],a,'',False)
    check_public_asset(visitor,original)
    for p in set(privateBytes)|set(a2bytes)|set(b2bytes)|{'/guard-private-media','/fixtures/kern-sample.png'}:
        h.status(visitor.request(p,html=True),404,'unselected private media/route excluded from static origin')
    # Retire a referenced asset: existing bytes and published revision survive.
    retired=h.result_json(publisher.post(M+'/'+str(a['id'])+'/retire',{}),200,'actual publisher retire selected asset')
    repeat=h.result_json(publisher.post(M+'/'+str(a['id'])+'/retire',{}),200,'retirement idempotent')
    h.check('retirement exact identity and no implicit output change',retired['retired'] is True and repeat==retired and item(editor,a['id'])['retired'] is True and g.hashes(snapshot(visitor))==g.hashes(old))
    h.check('retired asset absent default active listing and present explicit retired filter',not any(x['id']==a['id'] for x in library(editor)['items']) and [x['id'] for x in library(editor,'status=retired')['items']]==[a['id']])
    retiredDuplicate=h.result_json(upload(publisher,'duplicate.png','Guard attempted retired duplicate resurrection'),200,'normalized duplicate of retired asset')
    h.check('retired duplicate retains same immutable ID/title and cannot resurrect',retiredDuplicate['id']==a['id'] and retiredDuplicate['retired'] is True and retiredDuplicate['title']==a['title'])

    # Replace one image occurrence in a new draft; retained decorated use stays.
    revised=h.result_json(g.revise(editor,home,body=image(a2,'Guard replacement first use')+'\n\n'+image(a,decorative=True)),201,'save exact replacement with retained retired occurrence')
    h.check('replacement draft exact no public mutation',revised['draft']['id']!=home['draft']['id'] and revised['published_revision_id']==home['draft']['id'] and g.hashes(snapshot(visitor))==g.hashes(old))
    h.status(publisher.post(P,g.publication([home])),409,'stale selected image source revision denied');h.check('stale release retains old media bytes',g.hashes(snapshot(visitor))==g.hashes(old))
    selected=publish(publisher,[revised]);now=snapshot(visitor)
    h.check('exact static closure only two selected managed assets and companions',set(release_manifest()['media'])==set(original)|set(a2bytes))
    inspect_image(now['/'][3],a2,'Guard replacement first use',False);inspect_image(now['/'][3],a,'',True)
    check_public_asset(visitor,{**original,**a2bytes})
    for p in set(privateBytes)|set(b2bytes):h.status(visitor.request(p),404,'omitted private asset and same-hash companion namespace denied')
    later=h.result_json(g.revise(editor,revised,body=image(private,'Guard newer private replacement')),201,'newer private body never selected')
    rollback=h.result_json(publisher.post('/api/v1/site/rollbacks',{'request_id':str(uuid.uuid4()),'release_id':first['release_id']}),(200,202),'actual retained media rollback')
    for _ in range(50):
        if rollback['status']!='pending':break
        time.sleep(.2);rollback=h.result_json(publisher.request(P+'/'+rollback['request_id']),200,'rollback status')
    h.check('rollback exact old route, style, asset bytes and v3 descriptors',rollback['status']=='published' and g.hashes(snapshot(visitor))==g.hashes(old) and release_manifest()['media']==mf['media'])
    h.check('rollback keeps later private draft and immutable retirement',h.read(editor,home['id'])['draft']['id']==later['draft']['id'] and item(editor,a['id'])['retired'] is True)
    h.check('unselected private draft still retained exact',h.read(editor,unpublished['id'])['draft']['id']==unpublished['draft']['id'])
    print(f'GUARD B2A MEDIA HTTP SUMMARY {h.PASS} passed; zero raised failures. Browser/native quota/fault and actual outage separately.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD B2A MEDIA HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
