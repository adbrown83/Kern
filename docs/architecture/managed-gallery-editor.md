# Bounded native static Gallery (workstream)

The pinned stock Gutenberg Gallery and native Image children use a
curated content-only contract: 1–12 ordered direct managed Images, full
resolution source and no links, 1–8 native columns, flex layout only,
boolean crop, and optional existing safe inline captions outside the
images. Existing validated per-image attributes and stable immutable
asset IDs remain per occurrence. No dynamic Gallery, Grid variation,
random order, global aspect/size rewrite, arbitrary styles, external
image URLs, destructive editing or layout/template Gallery is enabled.

Native stock Gallery's Add callback sorts existing child blocks by an
asset-ID-to-index map. In actual Chromium, the original stock callback
receiving an ordered synthetic complete selection [42,77,42,88] moved the
existing noncontiguous repeated occurrences to [77,42,42,88]. The test
harness contains an isolated stock-only callback probe; the product
never uses that implementation. The native Add menu uses Frame's
ordered managed picker to select new active assets only, preserving all
existing block identities, order, and per-use metadata. The adapter
uses the documented native block-editor insertBlocks action to append
exact stock Image blocks (native createBlock/serialize/parse), never a
separate Gallery renderer. Existing parsed children preserve original
source through native cloning, so stock Gallery settings sync does not
overwrite per-use fields. The native attachment adapter allows only
single authorized item reads and bounded exact include-ID collection
reads, mapped to Kern's own authorized media item endpoints, no WP REST.

The actual native stock slash Gallery and Media Library chooser
inserted two managed assets with full/no-link/outside canonical parent
and valid ordered child references. The actual managed Add picker then
preserved 42/77/42 exact existing client IDs and decorated occurrence,
caption, focal/fit, and added 88 at the end. Native duplicate/new
occurrence and Move right are stock child toolbar/Options actions.
Columns and Crop use Gutenberg's public RangeControl and ToggleControl
bound to the actual native attributes; we do not mount the stock
destructive global inspector. Native gallery/child caption toolbar and
per-image descriptions/focal controls remain actual stock UI. Direct
gallery multi-file upload is not claimed; the managed picker supplies
the existing library upload workflow.

Press owns the separate versioned trusted Gallery stylesheet. The editor
uses the same local version before the approved theme stylesheet,
verifies supplied managed Gallery context bytes/version/path/hash, and
fails closed for review when the current saved Gallery context lacks
the exact style record or verification fails. Unsaved newly inserted
Gallery uses the trusted local stylesheet. Layout editing and legacy
editor do not offer Gallery.

Native serializer catalogue: six exact positive cases and four
negative cases (unapproved source defaults, grid, random, dynamic)
generated from actual Chromium pinned Gutenberg, not handwritten HTML.
Standalone real native insertion, duplicate/move and repeated-asset
append have been exercised; full reproducible UI and independent
actual integrated/public responsive fidelity tests are separate gates.

Native Image dimensions in a flex Gallery intentionally offer only the
aspect-ratio tool; stock selecting a ratio fixes Cover and does not
offer the usual standalone Image fit radio. A small contextual official
Gutenberg RadioControl for managed Gallery children with a selected
finite aspect now exposes Cover/Contain, writing only that child's
native scale attribute. Standalone Image has no duplicated control;
Gallery cell widths remain the columns layout's responsibility and
safe existing child dimensions are retained rather than rewritten.
Actual 7-group native browser acceptance confirms selecting Contain
changes the exact selected child's save bytes and computed object-fit,
Cover restores, and other same-asset occurrences stay byte-identical.

The approved independent block stylesheet must be imported with Vite's
raw-text import, not its CSS inline transform: actual production-style
builds minified the latter and caused an exact hash mismatch despite
visual parity. The raw approved version now verifies the byte-identical
content-addressed Gallery stylesheet in the actual iframe before enabling
review. A paired actual public/native test passed 1,680 asserted style
and relative geometry comparisons (five matched widths, three galleries,
eight images/child figures, five captions), exact stylesheet bytes and
hashes, public selected renditions, order, caption text and decorative
semantics. Missing or tampered Gallery style on a saved Gallery preserves
body and disables review. No public CSS hash or server contract changed.

## Reproducible standalone browser receipts

Build and serve the disposable Quill native harness and the exact paired
Press public fixture on separate loopback origins. Set
`QUILL_EDITOR_ORIGIN`, `QUILL_PUBLIC_ORIGIN`, and
`QUILL_PRESS_GALLERY_FIXTURE` (directory with exact body.html, context.json,
media.json and public.html). Use the already pinned test-only Playwright
and Chromium environment as for the Image harness. Run:

- `tests/quill-editor/gallery-acceptance.cjs`: seven actual native
  browser groups, including exact fixture acceptance/rejection, initial
  chosen-order multi-picker, original stock duplicate reorder diagnostic,
  corrected append preserving all occurrences/client IDs, native duplicate,
  mover, per-use fit/focal/alt/caption, Delete, columns/crop, gallery
  caption, exact save/reopen and no unexpected network or browser errors.
- `tests/quill-editor/gallery-parity.cjs`: 1,680 actual measured native
  versus independent static public geometry/style comparisons, including
  Gallery root x/y relative to main, child/image/caption relative to
  Gallery, crop flags, exact order, approved selected rendition paths,
  full stylesheet bytes and SHA, and saved missing/tampered block style
  rejected without changing the canonically saved body.

Both use the synthetic paired approved fixture only; editor media API is
mocked and routes exact public synthetic bytes after digest verification.
The third synthetic picker item uses a verified 320px companion's bytes
as its independent test-only immutable primary. These are standalone
editor/public-renderer component evidence, not a substitute for the
actual integrated app/DB/HTTP/security/mobile acceptance gate.

With the persistent native Outline and focused page editing mode, a selected Gallery also exposes **Gallery settings**, which focuses the existing native Gallery controls rather than duplicating them. The native GUI regression navigates exact Gallery/child identities through Outline, then uses the genuine block toolbar and keyboard to reach settings; this avoids ambiguous neighboring floating toolbars. Full-site Gallery geometry tests explicitly switch to **Show Site Context** after verifying the default body-only canvas, preserving the exact frozen Gallery and theme styles and previous parity tolerances.
