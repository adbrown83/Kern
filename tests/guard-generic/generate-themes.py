#!/usr/bin/env python3
"""Generate deterministic, safe synthetic approved source versions for local gate."""
import copy, hashlib, json, pathlib, sys

source=pathlib.Path(sys.argv[1]).resolve(strict=True)
root=pathlib.Path(sys.argv[2])
assert not root.exists(), 'fresh disposable destination required'
m=json.loads((source/'manifest.json').read_text())
assert m['id']=='kern-starter' and m['version']=='0.1.0'
assert {d['type'] for d in m['content_types']}=={'page','article'}
assert {t['id'] for t in m['templates']}=={'home','page','article','archive','not-found'}
data={}
for name,sha in m['sha256'].items():
    p=source/name; assert p.resolve().is_relative_to(source) and not p.is_symlink()
    data[name]=p.read_bytes(); assert hashlib.sha256(data[name]).hexdigest()==sha

def core_layout(marker,fields=()):
    blocks=['<!-- wp:kern/part {"id":"header"} /-->',f'<!-- wp:paragraph -->\n<p>{marker}</p>\n<!-- /wp:paragraph -->']
    blocks.extend('<!-- wp:kern/field '+json.dumps({'key':f},separators=(',',':'))+' /-->' for f in fields)
    return ('\n\n'.join(blocks+['<!-- wp:kern/content /-->','<!-- wp:kern/part {"id":"footer"} /-->'])).encode()

def save(name,version,manifest,files):
    out=root/name; assert not out.exists()
    manifest=copy.deepcopy(manifest); manifest['version']=version
    manifest['sha256']={key:hashlib.sha256(value).hexdigest() for key,value in sorted(files.items())}
    out.mkdir()
    for key,payload in files.items():
        dest=out/key;dest.parent.mkdir(parents=True,exist_ok=True); dest.write_bytes(payload)
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')

root.mkdir()
m['content_types'].append({'type':'field-note','label':'Field Note','plural_label':'Field Notes','path_prefix':'/notes','fields':[
    {'name':'observation','type':'string','required':True,'max_length':120},
    {'name':'observed_on','type':'date','required':True},
]})
m['content_type_defaults']['field-note']='note-detail'
for item,types,marker,fields in [
    ('note-detail',['field-note'],'Guard field note layout',('observation','observed_on')),
    ('alternate-page',['page'],'Guard alternate page layout',()),
    ('unused-page',['page'],'Guard unused optional layout',()),
    ('override-page',['page'],'Guard override optional layout',()),
]:
    f='templates/'+item+'.html'
    m['templates'].append({'id':item,'file':f,'roles':['detail'],'compatible_types':types,'admin_editable':True})
    data[f]=core_layout(marker,fields)
save('generic-add','0.2.0',m,data)
def removed(manifest,files,entry):
    x=copy.deepcopy(manifest); y=files.copy()
    x['templates']=[t for t in x['templates'] if t['id']!=entry];del y['templates/'+entry+'.html']
    return x,y
m3,d3=removed(m,data,'unused-page');save('generic-remove-unused','0.3.0',m3,d3)
b,bb=removed(m3,d3,'alternate-page');save('generic-remove-bound','0.4.0',b,bb)
o,oo=removed(m3,d3,'override-page');save('generic-remove-override','0.5.0',o,oo)
t,tt=removed(m3,d3,'note-detail')
t['content_types']=[d for d in t['content_types'] if d['type']!='field-note'];del t['content_type_defaults']['field-note']
save('generic-remove-type','0.6.0',t,tt)
# Source version removes the currently effective custom default while keeping
# its type registered and another valid compatible detail template. The pure
# package is valid; ownership-aware repository import must deny once bound.
effective,ee=removed(m3,d3,'note-detail')
effective['content_type_defaults']['field-note']='alternate-page'
for layout in effective['templates']:
    if layout['id']=='alternate-page':layout['compatible_types'].append('field-note')
save('generic-remove-effective','0.7.0',effective,ee)
# Same removal as 0.4 but distinct immutable source identity, imported before
# a later draft starts referring to the entry. Activation must recheck.
race,rr=removed(m3,d3,'alternate-page');save('generic-remove-race','0.8.0',race,rr)
print('Prepared seven synthetic approved source versions for generic registry acceptance.')
