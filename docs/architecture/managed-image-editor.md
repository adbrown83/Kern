# Phase 2B-a managed Image editor (first gate)

Normal content-body Image editing uses the pinned stock Gutenberg Image block.
The Frame media dialog and native file upload call Kern's authenticated media
API. The exact immutable primary URL and numeric attachment ID are saved as
stock Gutenberg markup; each use owns its alternative text or the native
explicit decorative flag. Existing fixture references remain readable; no
normal library entry is fabricated for them. A server-side asset-map denial
cannot be resolved by the editor unless the asset is actually available.

The three direct package declarations expose existing locked transitive
versions only: api-fetch 8.4.1, core-data 9.4.1, hooks 5.4.1. The attachment
store config and api-fetch middleware permit only a single read-only
attachment lookup mapped to Kern's same-origin media item endpoint; all
other WordPress API requests fail locally. No WordPress runtime or remote
fetch adapter is present. Missing/unavailable attachments retain their
original reference. The managed picker is opt-in for typed content only,
not layout overrides or legacy editor. External URL entry, image drops
and image HTML paste are rejected; arbitrary custom image attributes,
caption, link, resize, crop/focal and aspect-ratio editing are deferred.

## Native browser checks

Run from a disposable checkout with the pinned package lock and a local
Chromium/Playwright browser (see other Quill editor harness scripts). Build
tests/quill-editor using its Vite config, stage the repository synthetic
PNG under both fixtures/kern-sample.png and its exact immutable primary
media path under the harness dist directory, serve that directory only
on loopback, then run tests/quill-editor/managed-image-acceptance.cjs with
the same QUILL_EDITOR_ORIGIN, QUILL_PLAYWRIGHT_MODULE and
QUILL_CHROMIUM_PATH setup as browser-acceptance.cjs.

The harness exercises six groups of real native browser behavior against
a mocked local media API: slash insert/stock Media Library/Frame chooser,
contextual alt editing and blank/zero-width-only rejection, native
decorative flag and exact reopen, stock Replace, single multipart CSRF
stock Upload, and remote image drop/paste denial. It checks exact
canonical fixture bytes and no WordPress/third-party HTTP or browser
errors. The fixtures are actual pinned package serialization, not
invented HTML. Backend upload verification, authorization, media
normalization/retirement, public rendition output and integrated
editor-to-public publication must pass the independent application gate.

No gallery, SVG, animation, video, files, layout image uploads or remote
URL handling is claimed. This first gate does not claim native image
caption/focal/crop/aspect-ratio/resize or responsive edit/public parity;
a second scoped media gate must address these explicitly.

## Existing-image geometry correction

With media upload enabled, the stock MediaPlaceholder emits a native
DropZone even when its media buttons are disabled for a rendered Image.
This caused an extra 31.59px figure child and altered authored columns
geometry. The documented disableDropZone prop is now enabled only for
these already-rendered images (while preserving any upstream disabled
setting). Empty-image upload/drop and explicit Replace remain native.
The actual managed editing canvas and matching public fixture column
heights matched exactly at 1440, 1280, 768, 390 and 320px. The native
image acceptance runner also passed all six groups again. The parity
harness optionally enables managed body editing via QUILL_MANAGED_MEDIA=1.
The small-image mock now follows the backend companion-only renditions
contract (empty companions for a 64px original); it requires the paired
Frame DTO correction.

## Second image presentation gate (workstream)

For approved managed Image references only, the native content inspector
now exposes the stock dimensions slot: seven fixed aspect ratio presets
(and Original), Cover/Contain, pixel Width and Height, and the native
numeric focal position fields. The native caption toolbar is available
for non-decorative managed images. No replacement block, raw CSS, arbitrary
ratio, destructive source-image editor or free-drag resize is exposed.
Use the stock measured pixel fields to resize; free-drag handles are not
exposed because they can emit unsupported arbitrary aspect-ratio tokens.
Legacy/demo and layout images retain the original constrained grammar.

Bounded canonical attributes are width/height (integer 1..4096px or auto),
aspectRatio (1, 4/3, 3/2, 16/9, 2/3, 3/4, 9/16 or auto), scale (cover
or contain), focalPoint exact numeric x/y in [0,1] and caption (up to 2000
UTF-8 bytes, six approved inline tags plus breaks, meaningful content,
no links/attributes). Dormant focal attributes may survive choosing
Original, without generating object-position CSS. The native decorative
toggle clears the caption. Existing image bytes and other uses of the
same immutable asset are unchanged.

The actual pinned browser generator catalogue and
tests/quill-editor/image-controls-acceptance.cjs cover native serializer
fixtures, real aspects/fit/focal/width, actual caption edit, exact save
and reopen, decorative/Original reset, separate same-asset presentation
and unsafe-attribute refusals. Five groups and the previous six managed
Image groups passed against a disposable mock media API, no external or
WordPress network requests. Integrated publication and matched actual
public/Canvas responsive geometry remain independent application gates.

The independent renderer-paired native browser test
`tests/quill-editor/image-controls-parity.cjs` passed **300** style and
geometry comparisons across actual matched 1440/1280/768/390/320px
viewports. It uses a disposable Press-generated body/context/media/public
fixture directory (`QUILL_PRESS_IMAGE_FIXTURE`), built native editor
harness (`QUILL_EDITOR_ORIGIN`), and exact public release served at
`QUILL_PUBLIC_ORIGIN`, both loopback. The test verifies exact public HTML,
shared stylesheet digest and digest of every mock editor media response,
actual crop/fit/focal, responsive geometry, caption type and figure
margins for two uses of the same asset; selected public rendition paths
must be in the immutable approved map. No generated release or raster is
committed here. This is standalone real-browser/Press evidence; the
integrated application gate remains separate.

## Configured media limits and native upload error feedback

The native stock Upload delegates to the same media upload adapter as
the library, which reads the current site's configured upload limits
before each POST. The native error callback still clears the temporary
preview; Kern additionally displays the sanitized structured file error
(or a fixed generic error) in its existing accessible editor status,
because the standalone editor does not mount a WordPress snackbar list.
The native test mock returns the required direct/list limits DTO. The
actual browser verifies that current limits are read immediately before
the successful multipart POST, then a lowered 256-byte site ceiling
refuses the genuine 303-byte synthetic PNG before any additional POST,
clears the temporary preview, and visibly states the configured ceiling.
Seven managed-image and five native presentation groups passed with the
paired configured-limits shared adapter.

## Native picker cancellation focus

A native Replace menu item may disappear (or remain connected but
unfocusable) while the media picker is open. The picker captures the
actual contextual open toolbar trigger and selected native Image block
identity before opening. When Frame's dialog cannot restore the original
visible opener, the narrow fallback focuses that exact toolbar trigger,
or that same Image root in the actual editor iframe. It never sends
focus to a generic document body or unrelated block. The disposable
320px native browser acceptance verifies Escape restores the exact
initial Image chooser button, then Replace-picker Escape restores the
contextual toolbar or original selected Image, with canonical bytes
unchanged. It uses the paired Frame modal-focus and popover-placement
corrections, not a substitute menu.
