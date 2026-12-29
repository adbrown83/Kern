"""Generate a local synthetic approved theme with new values for the same token identities."""
import hashlib
import json
import pathlib
import sys

source = pathlib.Path(sys.argv[1]).resolve(strict=True)
destination = pathlib.Path(sys.argv[2])
assert not destination.exists(), 'use a fresh disposable directory'
manifest = json.loads((source / 'manifest.json').read_text())
assert manifest['id'] == 'kern-starter' and manifest['version'] == '0.1.0'
files = {}
for key, digest in manifest['sha256'].items():
    path = source / key
    assert path.resolve().is_relative_to(source) and not path.is_symlink()
    payload = path.read_bytes()
    assert hashlib.sha256(payload).hexdigest() == digest
    files[key] = payload

tokens = json.loads(files['theme.json'])
palette = {'text': '#26365b', 'background': '#ece4c6'}
spacing = {'1': '0.75rem', '2': '1.25rem', '3': '1.75rem', '4': '2.25rem'}
for row in tokens['settings']['color']['palette']:
    row['color'] = palette[row['slug']]
for row in tokens['settings']['spacing']['spacingSizes']:
    row['size'] = spacing[row['slug']]
files['theme.json'] = (json.dumps(tokens, indent=2) + '\n').encode()
manifest['version'] = '0.2.0'
manifest['sha256'] = {key: hashlib.sha256(value).hexdigest() for key, value in sorted(files.items())}
destination.mkdir(parents=False)
for key, payload in files.items():
    target = destination / key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(payload)
(destination / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
print('Prepared synthetic compatible token-only source 0.2.0.')
