# Press — renderer, theme and publication

**Owns:** one safe renderer, trusted theme/token/asset handling, immutable static release generation and coherent local origin activation. Mill owns durable request/revision authorization; Quill and Frame edit canonical content, not trust arbitrary saved HTML.

## Evidence

- Phase 1 native Press fixtures/releases 64/64: canonical/edited safe render, approved synthetic asset, preview/public parity, stale-request rejection, failure retaining prior bytes and atomic local origin activation. [Combined evidence](../architecture/phase1-evidence.md).
- Phase 2A isolated candidate: native multi-route/site 70/70, local static HTTP 26/26, expanded block fixtures 84/84 and Phase 1 regression 64/64. Scoped renderer/release evidence, not combined browser-to-database acceptance.
- Render stored input as untrusted; unknown blocks, malformed attributes/structure, unsafe URLs/assets and incompatible revisions fail closed. Keep original canonical body separately from derived safe markup.
- One renderer serves preview and publication. Capture immutable route/content/theme/media dependencies; build complete release outside public root, validate and change active pointer only under site lock and matching authorization. Previous release remains live on failure. Local pointer activation is not DB+filesystem or global CDN atomicity.

## Source and reproduction

[BlockRenderer](../../app/Domain/Publishing/BlockRenderer.php), [StaticReleaseStore](../../app/Domain/Publishing/StaticReleaseStore.php), [starter CSS](../../themes/starter/theme.css). Phase 2A candidate: php tests/PressPhase2/site.php; php tests/PressPhase2/blocks.php; python3 tests/PressPhase2/static-http.py with disposable generated public root as documented. Baseline commands in [Phase 1 evidence](../architecture/phase1-evidence.md).

See candidate [architecture](../architecture/architecture.md), [decisions](../architecture/decisions.md) and [theme contract](../architecture/theme-contract.md).

## Handoff and next work

2B starter theme has five default template roles only: home, page, article, archive, 404; developer-defined extra templates and bindings. Supported theme.json settings/tokens and same editor/public CSS. Trusted header/footer parts with immutable Gutenberg DB overrides resolved consistently for preview and site release; no arbitrary executable templates from editors. Add bounded media and versioned patterns/listing dependencies through a single renderer/manifest. Verify coherent recovery and failure retention with independent real HTTP tests. Native forms and other dynamic endpoints use narrow access; no private runtime data in public static output.
