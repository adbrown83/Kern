#!/usr/bin/env python3
"""Actual private upload limits with fresh local DB and explicit server config.
The runner sets either the lower limits or intentionally invalid config.
No external files, traffic, credentials or production resources.
"""
import importlib.util, os, pathlib, struct, sys, zlib, json
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_media',HERE.parent/'guard-media/http-media.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);h=m.h;g=m.g
M=m.M
LOW={'max_upload_bytes':100000,'max_dimension':800,'max_pixels':300000}
def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
def png(w,h,rgb=(80,120,200),target=None):
    raw=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+bytes(rgb)*w)*h,9))
    end=chunk(b'IEND',b'')
    if target:
        remaining=target-len(raw)-len(end)-12
        assert remaining>=8
        raw+=chunk(b'tEXt',b'Comment\0'+b'x'*(remaining-8))
    raw+=end
    if target:assert len(raw)==target
    return raw
def write(name,b):
    p=m.FIX/name
    assert not p.exists(),'fresh disposable fixture names'
    p.write_bytes(b)
def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    viewer=h.Session(admin).login('viewer@kern.test',os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    anon=h.Session(admin);visitor=h.Session(public)
    invalid=os.getenv('GUARD_MEDIA_INVALID_LIMITS')=='1'
    h.status(viewer.request(M+'/limits'),403,'viewer limits endpoint denied')
    h.status(anon.request(M+'/limits'),(401,403),'anonymous limits endpoint denied')
    h.status(m.upload(viewer,'private.png'),403,'viewer upload denied regardless configured limits')
    h.status(m.upload(editor,'private.png',csrf=False),419,'CSRF remains required regardless configured limits')
    # Ordinary content publication remains independent from upload limits.
    home=m.page(editor,'Guard limit-independent home','/',g.paragraph('Guard public content'))
    fallback=m.page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
    m.publish(publisher,[home,fallback],version='0.1.0')
    before=m.snapshot(visitor)
    if invalid:
        for actor in [editor,publisher]:
            for endpoint in [M+'/limits',M]:
                r=actor.request(endpoint);h.status(r,503,'invalid configured media limits fail closed for '+endpoint)
                h.check('invalid configuration response does not expose raw settings',b'KERN_MEDIA_MAX_' not in r[2] and b'workspace/' not in r[2])
            h.status(m.upload(actor,'private.png'),503,'invalid configured limits deny authorized direct upload')
            h.status(actor.request(M+'/1'),404,'invalid configuration cannot create first immutable media row')
        h.check('invalid upload configuration does not disturb previously published origin',g.hashes(m.snapshot(visitor))==g.hashes(before))
        print(f'GUARD INVALID MEDIA LIMITS HTTP SUMMARY {h.PASS} passed; zero raised failures. Fresh invalid configuration only.')
        return
    for key,var in [('max_upload_bytes','KERN_MEDIA_MAX_UPLOAD_BYTES'),('max_dimension','KERN_MEDIA_MAX_DIMENSION'),('max_pixels','KERN_MEDIA_MAX_PIXELS')]:
        assert int(os.environ[var])==LOW[key],'explicit lower test configuration required'
    for actor in [editor,publisher]:
        limits=h.result_json(actor.request(M+'/limits'),200,'actual authorized upload limits DTO')
        h.check('limits direct response exact configured integer thresholds',limits==LOW and all(type(v) is int for v in limits.values()))
        listing=m.library(actor)
        h.check('actual list discloses same exact limits and no media rows',listing['limits']==LOW and listing['items']==[] and listing['pagination']['total']==0)
    write('limits-exact-byte.png',png(32,32,(20,80,160),LOW['max_upload_bytes']))
    write('limits-plus-one-byte.png',png(32,32,(20,80,160),LOW['max_upload_bytes']+1))
    write('limits-exact-pixels.png',png(800,375,(90,40,70)))
    write('limits-plus-one-dimension.png',png(801,1,(40,90,120)))
    write('limits-plus-pixels.png',png(800,376,(80,160,20)))
    h.check('synthetic exact uploaded bytes and plus-one constructed',(m.FIX/'limits-exact-byte.png').stat().st_size==100000 and (m.FIX/'limits-plus-one-byte.png').stat().st_size==100001)
    cap=m.created(editor,'limits-exact-byte.png','Guard equal configured upload byte threshold')
    h.check('exact byte ceiling accepts valid normalized raster',cap['width']==32 and cap['height']==32)
    # Same pixels as existing asset, only input byte count differs. Must
    # reject before dedup, not silently return previously approved asset.
    h.status(m.upload(editor,'limits-plus-one-byte.png'),(413,422),'actual configured byte limit plus one denies direct multipart')
    pix=m.created(editor,'limits-exact-pixels.png','Guard equal dimension and pixel threshold')
    h.check('actual exact configured dimension/pixels accepted',pix['width']==800 and pix['height']==375 and pix['width']*pix['height']==300000)
    h.status(m.upload(editor,'limits-plus-one-dimension.png'),422,'actual dimension plus one denied below total pixels')
    h.status(m.upload(editor,'limits-plus-pixels.png'),422,'actual total pixels exceeded denied despite bounded dimensions/file')
    h.status(m.upload(editor,'primary.png'),422,'prior hard-limit valid image denied by lower configured dimensions')
    listing=m.library(editor)
    h.check('all denied uploads leave only the two accepted immutable rows',listing['pagination']['total']==2 and {x['id'] for x in listing['items']}=={cap['id'],pix['id']})
    h.check('exact accepted metadata unchanged after denied uploads',m.item(editor,cap['id'])==cap and m.item(editor,pix['id'])==pix)
    cap_bytes=m.asset_bytes(editor,cap);pix_bytes=m.asset_bytes(editor,pix)
    h.check('config limits never mutate unrelated exact published origin',g.hashes(m.snapshot(visitor))==g.hashes(before))
    for p in set(cap_bytes)|set(pix_bytes):h.status(visitor.request(p),404,'accepted private raster still absent unselected public origin')
    revised=h.result_json(g.revise(editor,home,body=m.image(cap,'Guard selected accepted raster')),201,'accepted boundary image safe canonical revision')
    m.publish(publisher,[revised]);m.check_public_asset(visitor,cap_bytes)
    for p in pix_bytes:h.status(visitor.request(p),404,'other accepted unselected raster remains private')
    print(f'GUARD LOWER MEDIA LIMITS HTTP SUMMARY {h.PASS} passed; zero raised failures. Configured upload thresholds only.')
if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD MEDIA LIMITS HTTP NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
