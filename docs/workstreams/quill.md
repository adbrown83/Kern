# Quill — Gutenberg editor

**Owns:** curated block registration, public Gutenberg APIs, serialization/reopen, editor-side validation and safe recovery, shared style loading into the actual editor canvas. Frame owns surrounding UI; Mill validates/persists; Press renders the same approved grammar.

## Evidence

- Phase 1: real standalone React/Gutenberg paragraph, heading, image and group; typing, nesting, exact save/reopen and common CSS without WordPress. [Editor spike](../architecture/quill-editor-spike.md), [combined evidence](../architecture/phase1-evidence.md).
- Phase 2A candidate: 13 curated stock types — paragraph, heading, image (synthetic only), group, list/list-item, buttons/button (normalized local URL entry), columns/column (bounded widths, stacked mobile), quote, separator, spacer (0–256px). Actual Chromium workstream test 17/17: canonical fixtures and empty documents, nested edits/reload, native insertion of lists/buttons, keyboard and explicit Undo/Redo, text clipboard copy/paste, unsupported paste/read-only original preservation and local URL entry/save/reopen. Zero observed warnings/errors/external or WordPress requests. Isolated admin suite 12/12, strict TypeScript/build passed. Workstream storage was mocked; Guard owns real integrated acceptance.
- Emit latest valid canonical body including final keystroke; preserve original and deliberately refuse unsupported/noncanonical editable content. Mount once per content item, remount only on deliberate reopen/new content. Browser checks are not server-side security.
- Common theme CSS loads into actual Gutenberg canvas. Do not promise full stock block capabilities, arbitrary clipboard HTML or WordPress compatibility.

## Source and reproduction

[FixtureEditor](../../resources/js/kern/FixtureEditor.tsx), [registry/fixture](../../resources/js/kern/fixture.ts), [starter CSS](../../themes/starter/theme.css); candidate editorHistory.ts in the same editor directory. Candidate detailed notes: [quill-phase2a.md](../architecture/quill-phase2a.md), browser runner [tests/quill-editor/browser-acceptance.cjs](../../tests/quill-editor/browser-acceptance.cjs), [contracts/fixtures](../../contracts/fixtures/) expanded/empty-paragraph fixtures.

Commands: npm ci --ignore-scripts --no-audit --no-fund; npm run typecheck; npm run test:admin; npm run build. See [dependency review](../architecture/dependency-license-review.md) and the exact package lock; keep upstream notices and emitted artifact obligations distinct from runtime behavior.

## Handoff and next work

Align supported block changes with Mill save validation and Press rendering before integrating, and retest old fixtures on version changes. Phase 2B: developer theme roles/settings, approved Gutenberg header/footer parts, bounded media picker/renditions, patterns and structured listing blocks. Safe server-accepted noncanonical imported content remains read-only, requiring deliberate canonical API/import policy later; no silent rewrite. History is bounded editor undo/redo, not server rollback; arbitrary HTML/block clipboard, focus restoration, wider inline linking/layout, gallery/hero/cards, full media/patterns/query/forms remain unproven or deferred. Verify actual public/editor parity and accessibility with Guard; do not add a second editor or reproduce the WP runtime.
