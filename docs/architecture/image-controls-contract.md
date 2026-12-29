# Managed Image controls: second bounded media gate (work in progress)

The first B2a milestone established an installation-local immutable approved raster library, native Image insertion/upload/replacement, meaningful per-use alt or explicit decorative semantics, private preview, selected static renditions and exact rollback. This next increment extends **only core/image** authoring and rendering; the published media registry and immutable underlying bytes remain unchanged.

## Contract and storage boundary

Caption, display width/height, aspect/fit and focal coordinates are properties of an individual serialized native Image block in its immutable content revision, not of the library asset or rendition. The canonical document remains byte-preserved in the content API and is accepted only through the same strict renderer grammar used at save, preview and static publication. Keep the existing theme and schema-version-3 frozen selected media map. Reusing one raster in two different Image blocks must allow independent per-use choices, without altering the shared title, default alt suggestion, image bytes or other uses. Replacing an occurrence requires a new content revision and explicit release selection; retirement remains active-picker archival.

The exact allowable native serialized attributes, markup and numeric/enum bounds will be recorded from the pinned Gutenberg package's actual browser output before they are enabled. No arbitrary CSS, client-provided source sets, external URLs, custom executable markup or unsupported controls are accepted. The server reconstructs only the safe expected style properties and escaped markup; caption follows the existing supported inline rich-text subset (no arbitrary HTML/link output). A valid approved media reference is still the original double-hash path with exact numeric asset ID. Responsive companion selection is server-owned, and each rendition remains byte-identical to its registered digest. Responsive sizing hints and actual crop/fit/object-position must be verified at real matched editor-canvas/public widths rather than claiming parity from a preview thumbnail.

## Acceptance gate

1. Actual stock native Image control interactions create and reopen exact canonical markup. Each enabled setting must work; unsupported settings must not imply readiness.
2. Real selected one-image identity with two differently authored uses: independent alt/decorative, caption, focal position, crop/aspect/width. Save creates exact immutable revision; old static release and other occurrence remain unchanged until explicit selection.
3. Server rejects malformed or mismatched native grammar, invalid dimensions/coordinates, arbitrary CSS/script/URL, external asset, non-primary URL and mismatched ID; rejection retains preceding saved and live pointers.
4. Compare real native editor and separately served activated public output at 1440/1280/768/390/320 matched viewport widths; verify authored media/caption bounds and relevant computed style values. Verify browser-selected responsive approved assets with actual static bytes, not a fabricated request.
5. Complete the previous managed raster HTTP/browser positives and prior native/editor geometry regressions; update deliberately unsupported-control assertions only for features this gate explicitly enables, preserving remaining negative coverage. Static release selection/rollback/outage remains exact.

## Later separate milestones

Gallery, Cover and Media & Text; PDF/download attachment, MP3 and MP4; reviewed YouTube/Vimeo/Maps embed integrations; uploaded shared layout images/site logos; menu/pattern/query/taxonomy and design-token/style-variant work each require separate scoped contracts and coordinated gates. SVG and playlist remain deferred. No file/video/remote embed, arbitrary plugin, theme script or authentication-platform expansion is part of this Image-controls gate.
