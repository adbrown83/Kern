#!/usr/bin/env python3
"""Generate original synthetic fixture image and deterministic rejection cases.
The canonical body must be Quill's actual pinned Gutenberg serialize() output.
This generator is not a Gutenberg parser or a security validator.
"""
from pathlib import Path
import argparse
import hashlib
import json
import re
import struct
import zlib

FIXTURE_PATH = '/fixtures/kern-sample.png'
ALT = 'A simple yellow kernel illustration'
HEADING = 'Kern fixture'
PARAGRAPH = 'A standalone Gutenberg editor can save and reopen nested content.'


def make_png(path: Path) -> None:
    # Original, deterministic 64x64 RGB drawing; no sourced assets or metadata.
    width = height = 64
    def chunk(name, data):
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data) & 0xffffffff)
    rows = []
    for y in range(height):
        row = bytearray([0])
        for x in range(width):
            if ((x-32)/18)**2 + ((y-31)/23)**2 <= 1:
                rgb = (255, 199, 61) if ((x-27)/11)**2 + ((y-23)/11)**2 <= 1 else (234, 168, 34)
            else:
                rgb = (248, 250, 245)
            row.extend(rgb)
        rows.append(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b''))


def generate(body: str) -> dict[str, tuple[str, str]]:
    # Protect against accidental mock or unexpected fixture; only mutate one locus.
    for marker in ('<!-- wp:group', '<!-- wp:heading', '<!-- wp:paragraph', '<!-- wp:image', '<!-- /wp:group -->', HEADING, PARAGRAPH, FIXTURE_PATH, ALT):
        assert marker in body, f'Canonical fixture lacks exact marker: {marker}'
    def once(old, new):
        assert old in body, f'Mutation marker not found: {old}'
        return body.replace(old, new, 1)
    def image_attr(scheme):
        # Replace one actual HTML src, not the comment or additional references.
        return once(f'src="{FIXTURE_PATH}"', f'src="{scheme}"')
    def unknown_attr(match):
        attrs = json.loads(match.group(1)) if match.group(1) else {}
        attrs['kernUnsupportedTestAttribute'] = 'GUARD_INERT'
        return '<!-- wp:group ' + json.dumps(attrs, separators=(',', ':')) + ' -->'
    unknown, changes = re.subn(r'<!-- wp:group(?:\s+({.*?}))?\s+-->', unknown_attr, body, count=1)
    assert changes == 1, 'Could not locate expected group opener'
    cases = {
        'unsupported-block': ('Unsupported core/html block', body + '\n<!-- wp:html -->\n<div>GUARD_INERT</div>\n<!-- /wp:html -->'),
        'arbitrary-markup': ('HTML outside registered block boundaries', body + '\n<div>GUARD_INERT</div>'),
        'mismatched-close': ('Mismatched block delimiter', once('<!-- /wp:heading -->', '<!-- /wp:paragraph -->')),
        'truncated-group': ('Unclosed outer or nested group delimiter', once('<!-- /wp:group -->', '')),
        'malformed-comment-json': ('Malformed block attributes JSON', once('<!-- wp:paragraph', '<!-- wp:paragraph {"bad":} ')),
        'unknown-attribute': ('Unexpected group attribute', unknown),
        'script-tag': ('Inert script-shaped element rejected by allowlist', once(PARAGRAPH, PARAGRAPH + '<script type="text/plain">GUARD_INERT</script>')),
        'event-handler': ('Inert event attribute rejected by allowlist', once('<img ', '<img onerror="void(0)" ')),
        'inline-style': ('Unapproved inline style rejected by Phase 1 token policy', once('<img ', '<img style="color:red" ')),
        'javascript-src': ('Non-http active URL scheme (no side effect)', image_attr('javascript:void(0)')),
        'encoded-javascript-src': ('Entity encoded scheme rejected after decode', image_attr('java&#x73;cript:void(0)')),
        'external-src': ('External unapproved image reference, reserved invalid hostname', image_attr('https://example.invalid/kern.png')),
        'protocol-relative-src': ('Protocol-relative unapproved image reference', image_attr('//example.invalid/kern.png')),
        'traversal-src': ('Traversal-like unapproved image reference', image_attr('/fixtures/../private.txt')),
        'svg-tag': ('Unregistered SVG element (no script)', once(PARAGRAPH, PARAGRAPH + '<svg><title>GUARD_INERT</title></svg>')),
        'unexpected-image-srcset': ('Unapproved asset through srcset', once('<img ', '<img srcset="https://example.invalid/kern.png 2x" ')),
        'malformed-html': ('Malformed heading wrapper inconsistent with block', once('</h2>', '</h3>')),
    }
    assert all(value != body for _, value in cases.values())
    return cases


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--canonical', type=Path, help='Exact serialize() output captured from Quill with pinned dependencies')
    ap.add_argument('--out', type=Path, default=Path(__file__).parent / 'fixtures')
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    png = args.out / 'kern-sample.png'
    make_png(png)
    print('image', sha(png))
    if args.canonical is None:
        print('No canonical input: image-only; rejection corpus intentionally not generated.')
        return
    body = args.canonical.read_bytes().decode('utf-8')
    cases = generate(body)
    canonical = args.out / 'canonical.html'
    canonical.write_bytes(body.encode('utf-8'))
    rejection_dir = args.out / 'reject'
    rejection_dir.mkdir(exist_ok=True)
    manifest = {'canonical': {'path': 'canonical.html', 'sha256': sha(canonical)},
                'asset': {'path': 'kern-sample.png', 'public_url': FIXTURE_PATH, 'sha256': sha(png), 'alt': ALT, 'mime': 'image/png'},
                'reject': []}
    for name,(description, value) in sorted(cases.items()):
        path = rejection_dir / (name+'.html')
        path.write_bytes(value.encode('utf-8'))
        manifest['reject'].append({'id': name,'path': str(path.relative_to(args.out)), 'description': description, 'expected_status': 422,'sha256':sha(path)})
    (args.out / 'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n', encoding='utf-8')
    print('canonical', sha(canonical), 'rejection cases', len(cases))

if __name__ == '__main__': main()
