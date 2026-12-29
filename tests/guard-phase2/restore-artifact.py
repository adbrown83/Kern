#!/usr/bin/env python3
"""Copy only a verified synthetic active immutable static artifact to a fresh
isolated restore root. No DB, sessions, requests, draft content or original site
mutation. Re-serve through Press's manifest-aware loopback origin separately.
"""
import argparse,hashlib,json,os,re,shutil
from pathlib import Path
from urllib.parse import urlsplit
p=argparse.ArgumentParser();p.add_argument('source_root',type=Path);p.add_argument('fresh_restore_root',type=Path);a=p.parse_args()
assert os.getenv('GUARD_DISPOSABLE')=='1','Refusing: only explicit disposable synthetic artifact restore'
source=a.source_root.resolve(strict=True);out=a.fresh_restore_root.absolute();assert not out.exists() and not out.is_symlink(),'Restore root must be fresh, absent';assert source not in out.parents and out not in source.parents,'Restore root must be separate'
target=os.readlink(source/'current');assert re.fullmatch(r'releases/[a-f0-9]{64}/public',target),'Unexpected active release pointer';public=source/target;release=public.parent;assert public.resolve()==public and release.is_dir()
manifest=json.loads((release/'manifest.json').read_text());assert manifest['release_id']==release.name
origin=urlsplit(manifest['origin']);assert origin.scheme=='https' and origin.hostname and (origin.hostname.endswith('.test') or origin.hostname.endswith('.example')),'Only known synthetic canonical origin permitted'
assert set(x.name for x in release.iterdir())=={'manifest.json','public'} and not any(x.is_symlink() for x in release.rglob('*')),'Unexpected release-private files/symlinks'
def file_hashes(root):return {str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob('*') if f.is_file()}
assert file_hashes(public)==manifest['artifact_sha256'],'Source release artifact hash mismatch or extra file'
out.mkdir(parents=False);(out/'releases').mkdir();shutil.copytree(release,out/'releases'/release.name);(out/'current').symlink_to(target)
restored=out/target;assert (restored.parent/'manifest.json').read_bytes()==(release/'manifest.json').read_bytes();assert file_hashes(restored)==manifest['artifact_sha256']
print('PASS exact separate synthetic static manifest and',len(manifest['artifact_sha256']),'artifact hashes restored;',len(manifest['routes']),'routes,',len(manifest['redirects']),'redirects; not DB restore')
