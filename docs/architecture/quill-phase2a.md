# Quill — Phase 2A curated Gutenberg compatibility

**Scope:** additive website-block expansion over the Phase 1 prototype, not the completed Phase 2 application. Same pinned package versions and contract version 1; no root package/lockfile changes and no WordPress REST/runtime shim. Registered stock components via the library's documented per-block initializer API. `core/missing` is internal recovery only, not an allowed authoring block.

## Supported contract

All saved content must satisfy the same constrained renderer contract. PHP is the authority for validation and publication; the browser compatibility preflight makes unsupported editing transitions visible before Save and is not a security boundary.

| Block | Nested structure | Supported content/attributes; restrictions |
| --- | --- | --- |
| Paragraph | document, group, column, quote | Plain text and inline strong/em/s/code/sub/sup/br; no inline links, arbitrary HTML or style overrides. Empty paragraph is valid create default. |
| Heading | document/group/column | h1–h6, same constrained inline subset; no arbitrary alignment/style. |
| Image | document/group/column | Approved synthetic fixture image only, alt text, optional positive integer matching ID, full size, no link/caption/remote upload or transforms. |
| Group | document/group/column | Nonempty supported root-block children; default div and optional constrained layout only. |
| List/list-item | list contains items; item may contain one nested list | Unordered or default decimal ordered list; nonblank inline labels; no custom start/reverse/list type/inline alignment. |
| Buttons/button | buttons contains buttons | Stock wrappers + nonblank link label, normalized root-relative local route. No author-defined HTML button actions, external/query/hash/reserved-system links, targets, rel, variant CSS or design attributes. Publication checks actual route resolution separately. |
| Columns/column | one to six nonempty column children | Default stacked mobile, either all default equal widths or all integer 1–100% explicit widths summing to 100%; no fractional/arbitrary CSS, mixed widths or no-stack mobile overrides. |
| Quote | one or more paragraphs | Default blockquote, optional inline citation; no arbitrary nested block types or text alignment. |
| Separator | leaf | Default hr + stock alpha-channel classes, no custom opacity/color/styles. |
| Spacer | leaf | Height integer 0–256px (default 100px); no width/other styles. |

The client rejects foreign parent/child placements, unapproved attributes, invalid types, documents exceeding 128 blocks, eight nesting levels or 128 KiB. Incomplete editor transitions may remain visible for correction (e.g. empty list-item or incomplete button); invalid bytes are not passed to the parent Save adapter. Undo can discard an incomplete transition explicitly. This does not certify every block UI setting; the renderer still independently validates and rejects unsupported markup. Stock button label, direct local URL editing and keyboard creation are proven; a route-suggestion picker, broader page-link and content-reference editing UI, gallery, media store, hero/cards/accordion, dynamic content listings, synced patterns and forms remain later work.

## Save/reopen, history and unsupported source

- Exact editor-generated body remains canonical; immutable server revisions are not normalized in place. Existing Phase 1 fixture still parse/serializes byte-identical with the expanded registry.
- Explicit Undo/Redo and Ctrl/Cmd+Z/Shift+Z are a bounded **session-local** history of up to 40 distinct valid canonical snapshots; no server revision rollback. Typing granularity follows emitted valid body changes rather than WordPress post-editor transaction history. Selection/focus restoration after snapshot reparse is not guaranteed.
- Unsupported or non-byte-canonical already-saved documents do not mount editable content. The original source remains visible read-only, with exact markup available for inspection; Save stays disabled. No lossy repair or automatic rewrite. The editor-only API path must send canonical source. PHP can accept some harmless renderer-safe noncanonical bytes, such as extra whitespace; production needs an authoritative version-aware canonical validation/recovery policy with reviewed migration into a **new** revision. Until then no general import/automated repair.
- Explicit paste guard refuses unsupported serialized block-comment plain text, leaving document and clipboard unchanged. Real plain-text clipboard copy/paste within nested rich text is verified; arbitrary HTML paste/block clipboard conversion, multi-block clipboard behavior and inter-application format preservation are not claimed.
- Canonical empty paragraph is a valid create default. An entirely empty editor exposes an explicit Add paragraph action using the same stock Block API; an empty body itself cannot save.

## Reproduce isolated browser checks

With exact Phase 1 lockfile dependencies installed:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run test:admin
npm run build
node_modules/.bin/vite build --config tests/quill-editor/vite.config.ts
mkdir -p tests/quill-editor/dist/fixtures
cp public/fixtures/kern-sample.png tests/quill-editor/dist/fixtures/
python3 -m http.server 5189 --bind 127.0.0.1 --directory tests/quill-editor/dist
```

Run the browser test with standard Playwright installed in the test environment (not a runtime dependency), in the same local process/network namespace as the fixture server:

```sh
QUILL_EDITOR_ORIGIN=http://127.0.0.1:5189 \
QUILL_PLAYWRIGHT_MODULE=/path/to/playwright-or-playwright-core \
QUILL_CHROMIUM_PATH=/path/to/chromium \
node tests/quill-editor/browser-acceptance.cjs
```

`QUILL_PLAYWRIGHT_MODULE` and `QUILL_CHROMIUM_PATH` are optional for standard installed Playwright. The test restricts execution to loopback and blocks nonlocal requests. `tests/quill-editor` imports the genuine product editor but uses localStorage only as a mock; it is not included in the private Laravel editor build. Optional evidence directory is explicit and ignored. No production data or external publication.

Actual Chromium tests passed stock slash insertion and keyboard creation of new list and one-button wrapper with direct site-relative URL, and initial v1 and expanded v2A fixture serialization (all 13 registered types), equal-width columns and empty paragraph; visible nested stock blocks; final-character save; native Enter list-item insertion; stock button label and quote edit; Ctrl+Z and explicit Undo/Redo; actual keyboard clipboard copy/paste across nested blocks; exact edited reload; unsupported paste and original saved source preservation; rejected generated orphan button, external/reserved links, mixed widths and oversize spacer; empty paragraph and empty document create workflows; no page errors, invalid-block warnings or WordPress/external requests. This is an isolated browser result, not proof of Laravel/PostgreSQL/published static parity. The combined Guard browser-to-server-to-static-release gate is still required.

Fixtures generated with actual pinned packages/Chromium, no trailing newline:
- `contracts/fixtures/kern-fixture.html` (unchanged Phase 1)
- `contracts/fixtures/kern-phase2a.html` SHA256 `559ee7aef8efc282a2260359ecfd8a1527d99e4c8d98efefa647319675a94ac1`
- `contracts/fixtures/kern-phase2a-columns.html` SHA256 `a2e7d6a4f48451432e89e81e5883af931aa0a5831af5a3e5b76a3790538a4a1e`
- `contracts/fixtures/kern-empty-paragraph.html` SHA256 `2f59bce9d7bb9687def305689da57e9d2f65a70e06657df5b60b37075342482c`
- `contracts/fixtures/kern-phase2a-edited.html` SHA256 `528ca3e0b28e4f9a0530849f4fc4006e19509dd7df162d932518d8f15ecbe95c` (actual real browser edit, insertion and clipboard results, not hand-authored).
