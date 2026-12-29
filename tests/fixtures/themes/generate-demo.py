"""Explicit disposable local demo package from core starter, never installed by default."""
import hashlib,json,pathlib,sys
source=pathlib.Path(sys.argv[1]).resolve(strict=True)
destination=pathlib.Path(sys.argv[2]);assert not destination.exists()
manifest=json.loads((source/"manifest.json").read_text())
assert manifest["id"]=="kern-starter" and manifest["version"]=="0.1.0"
assert {d["type"] for d in manifest["content_types"]}=={"page","article"}
files={}
for key,h in manifest["sha256"].items():
    p=source/key;assert p.resolve().is_relative_to(source) and not p.is_symlink()
    files[key]=p.read_bytes();assert hashlib.sha256(files[key]).hexdigest()==h
manifest["content_types"] += [
 {"type":"service","label":"Service","plural_label":"Services","path_prefix":"/services","fields":[{"name":"summary","type":"string","required":True,"max_length":500}]},
 {"type":"staff","label":"Staff member","plural_label":"Staff","path_prefix":"/staff","fields":[{"name":"role","type":"string","required":True,"max_length":160}]}
]
for entry in manifest["templates"]:
    if entry["id"]=="page":entry["compatible_types"]+=["service","staff"]
manifest["content_type_defaults"].update({"service":"page","staff":"page"})
files["parts/footer.html"]=b'<!-- wp:paragraph -->\n<p>Kern Demo Company</p>\n<!-- /wp:paragraph -->'
manifest["sha256"]={k:hashlib.sha256(v).hexdigest() for k,v in sorted(files.items())}
destination.mkdir()
for key,data in files.items():
    p=destination/key;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
(destination/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
