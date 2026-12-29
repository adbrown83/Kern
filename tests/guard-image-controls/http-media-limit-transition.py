#!/usr/bin/env python3
"""Actual existing asset across upload-policy changes in an owned disposable runtime.
Runner restarts ONLY its own Laravel HTTP server on the same test DB/release
root between prepare, lower and invalid phases. No production services.
"""
import importlib.util, json, os, pathlib, sys, time, uuid
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('guard_media',HERE.parent/'guard-media/http-media.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);h=m.h;g=m.g
M=m.M;C=m.C;P=m.P
DEFAULT={'max_upload_bytes':8388608,'max_dimension':4096,'max_pixels':16777216}
LOWER={'max_upload_bytes':100000,'max_dimension':800,'max_pixels':300000}
def hashes(visitor):
    return {p:list(v) for p,v in g.hashes(m.snapshot(visitor)).items()}
def restore(publisher,release):
    r=h.result_json(publisher.post('/api/v1/site/rollbacks',{'request_id':str(uuid.uuid4()),'release_id':release}),(200,202),'actual historical-image rollback')
    for _ in range(50):
        if r['status']!='pending':break
        time.sleep(.2);r=h.result_json(publisher.request(P+'/'+r['request_id']),200,'rollback status')
    h.check('historical-image rollback activated',r['status']=='published')
def main():
    assert os.getenv('GUARD_DISPOSABLE')=='1' and os.getenv('DB_DATABASE')=='kern_test'
    phase=sys.argv[1];assert phase in ['prepare','lower','invalid']
    path=pathlib.Path(os.environ['GUARD_MEDIA_LIMIT_STATE']).resolve()
    # Unique owned fixture directory and exact phase; state file contains
    # synthetic verified IDs/metadata/hashes only, never credentials.
    assert path.parent.is_dir()
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);public=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=public
    editor=h.Session(admin).login('editor@kern.test',os.environ['GUARD_EDITOR_PASSWORD'])
    publisher=h.Session(admin).login('publisher@kern.test',os.environ['GUARD_PUBLISHER_PASSWORD'])
    visitor=h.Session(public)
    if phase=='prepare':
        assert not path.exists(),'fresh disposable state only'
        h.check('initial actual upload config equals hard defaults',h.result_json(editor.request(M+'/limits'),200,'default limits')==DEFAULT)
        asset=m.created(editor,'primary.png','Guard historical larger raster','Historical default alt')
        h.check('original accepted before reduction and exceeds future dimension/pixel ceilings',asset['width']==1440 and asset['height']==960 and asset['width']>LOWER['max_dimension'] and asset['width']*asset['height']>LOWER['max_pixels'])
        home=m.page(editor,'Guard historical image','/',m.image(asset,'Historical original contextual alt'))
        fallback=m.page(editor,'Guard fallback','/404',g.paragraph('Guard not found'))
        release=m.publish(publisher,[home,fallback],version='0.1.0')
        m.check_public_asset(visitor,m.asset_bytes(editor,asset))
        state={'asset':asset,'home':home['id'],'original_revision':home['draft']['id'],'release':release['release_id'],'hashes':hashes(visitor),'manifest_media':m.release_manifest()['media']}
        path.write_text(json.dumps(state,sort_keys=True))
    else:
        state=json.loads(path.read_text());asset=state['asset']
        if phase=='lower':
            h.check('restarted actual server advertises reduced ceilings',h.result_json(editor.request(M+'/limits'),200,'lower configured limits')==LOWER)
            listing=m.library(editor);h.check('historical larger image remains discoverable unchanged under lower limit',listing['limits']==LOWER and listing['items']==[asset])
            h.status(m.upload(editor,'duplicate.png','Guard attempted historical duplicate'),422,'reduced limits deny new oversized original, even a normalized duplicate')
        else:
            h.status(editor.request(M+'/limits'),503,'invalid configuration direct new-upload limits denied')
            h.status(editor.request(M),503,'invalid configuration list fails safely')
            h.status(m.upload(editor,'private.png'),503,'invalid configuration denies even small direct upload')
        h.check('historical exact authorized detail survives changed upload policy',m.item(editor,asset['id'])==asset)
        original=m.asset_bytes(editor,asset);m.check_public_asset(visitor,original)
        h.check('existing public bytes/status after policy restart exact original',hashes(visitor)==state['hashes'] and m.release_manifest()['media']==state['manifest_media'])
        target=C+'/'+state['home']+'/revisions/'+state['original_revision']+'/preview'
        preview=editor.request(target,html=True);h.status(preview,200,'historical exact saved preview survives changed upload policy')
        h.check('historical preview remains private/no-store', 'no-store' in preview[1].get('Cache-Control',''))
        m.inspect_image(preview[2],asset,'Historical original contextual alt',False)
        current=h.read(editor,state['home']);alt='Historical authorized use under '+phase+' policy'
        revised=h.result_json(g.revise(editor,current,body=m.image(asset,alt)),201,'new exact content revision may reuse previously approved original')
        h.check('new revision reuses historical asset without changing original public bytes',revised['published_revision_id']==state['original_revision'] and hashes(visitor)==state['hashes'])
        m.publish(publisher,[revised]);published=m.snapshot(visitor)
        m.inspect_image(published['/'][3],asset,alt,False)
        h.check('explicit new release retains exact historical asset descriptors',m.release_manifest()['media']==state['manifest_media'])
        m.check_public_asset(visitor,original)
        restore(publisher,state['release'])
        h.check('exact original release restored after changed-policy republish',hashes(visitor)==state['hashes'] and m.release_manifest()['media']==state['manifest_media'])
        h.check('rollback preserves newer revision and exact immutable historical media detail',h.read(editor,state['home'])['draft']['id']==revised['draft']['id'] and m.item(editor,asset['id'])==asset)
    print(f'GUARD MEDIA LIMIT TRANSITION {phase.upper()} SUMMARY {h.PASS} passed; zero raised failures.')
if __name__=='__main__':
    try: main()
    except Exception as e: print(f'GUARD MEDIA LIMIT TRANSITION NOT PASSED after {h.PASS}: {e}',file=sys.stderr);sys.exit(1)
