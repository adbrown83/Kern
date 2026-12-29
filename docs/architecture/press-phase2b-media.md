# Press: Phase 2B2a selected raster media

**Status:** bounded renderer/static-origin workstream checkpoint, not production hosting, complete Media Library or whole B2a acceptance. Backend upload normalization, actual editor picker, authorization and database persistence are separately tested.

## Frozen input and selected output

The existing stock Image block remains the canonical document format (numeric media ID, local normalized original URL, contextual alt, matching image class, full variant, no link). Managed images require meaningful contextual alt text or the stock explicit `isDecorative:true` marker with empty alt and `role="none"`. No inferred decoration or arbitrary roles. New registered body images use `/media/<normalized-original-sha256>/<raster-byte-sha256>.<png|jpg|webp>`. The original repeats the same digest twice. Companion renditions sit in the original's namespace; identical companion bytes from different originals do not collide. The original ID must match stock markup and the approved immutable registry record. No URL fetching, remote image URLs, SVG, arbitrary paths, user supplied responsive markup or scripts.

`BlockRenderer::mediaReferences($body)` returns a deduplicated `[{path,id}]` list. It validates the exact existing stock delimiter, block/nesting and image grammar using isolated probe records. This is syntactic extraction, not media authorization. Final preview/render and publication always use the actual approved selected records.

Full-site snapshot schema version 3 extends the themed v2 snapshot with exact `media` map:

~~~text
/media/<original>/<bytes>.png => {
  id: positive integer, width: integer, height: integer,
  mime: image/png | image/jpeg | image/webp,
  sha256: <byte digest>, original_sha256: <normalized original digest>,
  renditions?: [{path,width,height,mime,sha256}]
}
~~~

Companion entries carry the same ID and original digest, and omit nested renditions. A normalized original declares precisely the companion widths from 320/768/1280 pixels that are strictly less than the original width; companion dimensions follow proportional height within rounding tolerance, MIME and original namespace must match, ordered by width. Each actual byte artifact is authorized, content-hashed, checked for the expected MIME and dimensions, ≤8MiB and ≤4096px per dimension. Selected release has ≤256 media artifacts and ≤64MiB total raster bytes. Backend performs actual upload decoding/normalization, controls metadata and private storage; these checksum/dimension checks at release are defense in depth, not a substitute for decoding untrusted uploads.

The frozen map must contain exactly ordinary selected body references plus their companions. Unselected uploaded assets and direct companion URLs in authored image blocks fail. Layout/template/part upload references are not enabled in B2a, even if a body references the same approved media. Existing explicitly configured synthetic demo PNG remains the sole legacy fixture adapter. Legacy v1/v2 site snapshots retain old behavior and cannot introduce registered uploads. CSS and asset bytes remain immutable; build checks the supplied map exactly matches the v3 snapshot before activation.

Generated public HTML emits intrinsic width/height, escaped alt and approved deterministic responsive `srcset` from immutable companions plus original, with a conservative viewport size hint (slot-specific sizing deferred). A single renderer remains authoritative for preview/public. No block canonical markup is rewritten into generated public markup. Retained original media and old release artifacts support coherent rollback. A failed/missing/changed byte or invalid dependency prevents activation and leaves the prior complete public origin live. Active private release manifest includes exact selected media map and content hashes; no unrelated media bytes are copied.

The disposable static origin serves only manifest-declared artifact paths, correct raster MIME and nosniff, verified exact hash and fallback behavior. Production Nginx/CDN configuration, cache invalidation, release retention/collection and operational hardening remain separate.

## Reproduce scoped native tests

~~~sh
# Use a new empty disposable fixture directory; Pillow is only the independent
# synthetic fixture generator, not an application runtime dependency.
python tests/PressPhase2BMedia/make-fixtures.py "$FIXTURE_ROOT"
php tests/PressPhase2BMedia/media.php "$FIXTURE_ROOT"
# Native test reports a disposable PUBLIC_ROOT for optional real HTTP smoke.
python3 tests/PressPhase2/static-http.py "$PUBLIC_ROOT" --serve PORT
~~~

The native tests verify actual synthetic PNG/JPEG/WebP artifacts, three companion widths, selected source/ID/MIME/digest and shape rejection, body-only scope, preview/public parity, full release activation, old media omission, failure survival and retained coherent rollback. HTTP smoke confirms actual raster bytes/MIME and 404 on unapproved paths. Prior Phase 1/2A/B1 native tests remain required. Separate actual editor-produced fixture, upload pipeline and integrated browser verification are necessary before calling the feature complete.
