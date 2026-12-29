"""Create a disposable compatible developer theme upgrade, not a deployed theme.
No external files/media/network; destination must not already exist."""
import hashlib,json,pathlib,sys
source=pathlib.Path(sys.argv[1]).resolve(strict=True)
destination=pathlib.Path(sys.argv[2])
assert not destination.exists(), "fresh synthetic destination required"
manifest=json.loads((source/"manifest.json").read_text())
assert manifest["id"]=="kern-starter" and manifest["version"]=="0.1.0"
files={}
for key,digest in manifest["sha256"].items():
    path=source/key
    assert path.resolve().is_relative_to(source) and not path.is_symlink()
    payload=path.read_bytes()
    assert hashlib.sha256(payload).hexdigest()==digest
    files[key]=payload
manifest["version"]="0.2.0"
files["parts/header.html"]=b'<!-- wp:paragraph -->\n<p>Updated source header 0.2.0</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:kern/navigation /-->\n'
tokens=json.loads(files["theme.json"])
tokens["settings"]["layout"]["contentSize"]="46rem"
files["theme.json"]=(json.dumps(tokens,indent=2)+"\n").encode()
manifest["templates"].append({"id":"special","file":"templates/special.html","roles":["detail"],"compatible_types":["page","service"],"admin_editable":True})
files["templates/special.html"]=b'<!-- wp:kern/part {"id":"header"} /-->\n\n<!-- wp:paragraph -->\n<p>Special compatible layout</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:kern/content /-->\n\n<!-- wp:kern/part {"id":"footer"} /-->\n'
manifest["sha256"]={key:hashlib.sha256(value).hexdigest() for key,value in sorted(files.items())}
destination.mkdir(parents=False)
for key,payload in files.items():
    target=destination/key
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(payload)
(destination/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
print("Prepared synthetic approved source version 0.2.0.")
