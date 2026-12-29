# Press: bounded native Gallery (Phase 2B2 gallery gate)

**Status:** native renderer and frozen core presentation workstream WIP. Actual browser authoring, integrated API/save/reopen and matched native canvas/public responsive acceptance are separate gates.

## Canonical authored document

The pinned stock Gutenberg Gallery block saves its ordered direct Image children in a native `figure.wp-block-gallery.has-nested-images` wrapper. Supported parent attributes are explicit `linkTo:"none"`, `sizeSlug:"full"`, optional integer `columns` 1–8, optional boolean `imageCrop` (default true), optional exact `layout:{type:"flex"}`, and optional `captionPosition:"outside"`. The wrapper class is derived exactly from these attributes: `columns-default` or `columns-N`, plus `is-cropped` when enabled. No arbitrary wrapper attributes/styles/HTML or unsupported dynamic source, random order, links, grid variation, overlay caption controls or other block types.

One to twelve direct managed Image children, each an approved registered full original with exact numeric ID/path and the existing bounded Image grammar. Repeated original uses may have distinct alt/decorative state, safe caption or per-use presentation; preserve exact child order while deduplicating reference and selected raster artifacts. Legacy demo fixtures, nested Galleries, arbitrary children, direct rendition URLs, remote or unregistered uploads are denied. A Gallery-level caption is the stock `figcaption.blocks-gallery-caption.wp-element-caption` and the same meaningful curated inline rich text (bounded 2000 bytes; no links/event attrs/scripts). Gallery is ordinary body-only; no uploaded Gallery in templates or parts.

Reference extraction recursively follows the actual parsed body and runs through the same strict final markup validator; it never grants media authorization. Existing v3 selected media map, normalized original/companion SHA and MIME, identity and byte limits, static release atomicity and rollback remain authoritative. No media schema/storage changes.

## Separate immutable core presentation

The source `resources/kern/gallery-v1.css` is original developer-authored shared presentation for the supported Gallery subset, not a copy of WordPress theme styles. It implements responsive equal-column layout, default up to three columns by child count, finite explicit columns, mobile column bounds, crop default cover/square and outside readable captions. Existing approved explicit inline Image controls retain their per-use values. This is a curated shared Kern presentation, not a claim of all WordPress Gallery design variants.

Snapshot v3 optionally adds exact `block_styles:{gallery:{version:1,sha256,path,bytes}}` only when selected body content references Gallery. The stylesheet path is `/assets/kern-gallery-<sha256>.css`, validated against the approved version and bytes. The renderer emits its separate link before the existing theme stylesheet only on Gallery pages; editor uses the exact same approved bytes before theme CSS. The existing approved theme source/version/digest is unchanged, and non-Gallery snapshots retain previous CSS links and artifacts. No silent default theme upgrade or rewrite of retained revisions. The private release manifest records the version/digest/path and the immutable public artifact contains exact bytes. Missing/mismatched/unreferenced style records fail closed. A later release that selects no Gallery omits its CSS asset and unselected raster artifacts; retained rollback restores exact prior CSS and media bytes with HTML. Future core style revisions require distinct approved versioned source, not overwriting the earlier version.

## Native fixture verification

Use the existing synthetic raster generator, actual pinned Chromium-generated Quill Gallery fixtures and integrated source containing the shared BlockStyles helper:

~~~sh
python tests/PressPhase2BMedia/make-fixtures.py "$FIXTURE_ROOT"
php tests/PressPhase2BGallery/gallery.php contracts/fixtures "$FIXTURE_ROOT"
~~~

The suite exercises real native fixture bytes for default/explicit columns, crop flags, repeated images, child/caption/decoration and unsupported stock dynamic/grid/random/default attachment variants. Negative probes include malformed wrappers, invalid columns/children, legacy/companion/ID misuse, unsafe markup and mutated/unreferenced stylesheet. It verifies selected v3 render/preview, separate exact stylesheet hash/path, non-Gallery route omission, failed publication and retained rollback. The disposable HTTP origin and actual native editor remain explicit separate evidence; this is not production hosting or full Gutenberg compatibility.
