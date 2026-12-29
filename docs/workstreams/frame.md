# Frame — admin implementation and editorial UX

**Owns:** admin navigation/list/create, typed fields/routes/SEO, exact revision save/preview/publish controls, clear editorial status, keyboard/reflow and actual browser interaction. Quill owns the single editor; Mill owns validation/policies; Press owns public renderer. Canvas challenges design and hands off approved concepts for Frame to implement.

## Evidence

- Phase 1 minimal shell with real Gutenberg iframe, exact final character saved, fresh session reopen, public publication. [Phase 1 evidence](../architecture/phase1-evidence.md).
- Phase 2A candidate: content lists/create for pages/services/staff/articles, typed path/field/SEO revisions and protected paths, explicit home/fallback first release, single-item selection, exact same-request pending resume, failure/preflight distinction and conflict retention. Contributor cannot use publisher affordances. UI permission is never server authorization.
- Strict TypeScript, Vite build and 15/15 admin state tests pass. Real Chromium with actual React/Gutenberg bundle and **synthetic HTTP responses only**: keyboard skip, empty/list/create, explicit initial publish and unselected draft privacy, preflight rejection and durable failed receipt retention, typed/path/SEO + final Gutenberg keystroke save, exact preview, single publish, same-ID/selection durable resume across navigation and editor, protected paths, conflict, contributor controls and 390px page-width smoke. Not real Laravel/PostgreSQL/Press integration or WCAG conformance; final combined gate is Guard's.

## Source and reproduction

[AdminPage](../../resources/js/kern/AdminPage.tsx), [state](../../resources/js/kern/state.mjs), [boot](../../resources/js/kern/main.tsx), [admin CSS](../../resources/js/kern/admin-shell.css). Candidate ContentDirectory.tsx, ContentFields.tsx, PublishSelection.tsx, content.ts and site-publication.ts in resources/js/kern.

npm run typecheck; npm run test:admin; npm run build; candidate node tests/frame/content-ui-mock.mjs with isolated Chromium setup in [Frame test README](../../tests/frame/README.md). Unknown outcome stays unknown until exact status; only durable matching pending allows explicit resume of original request/selection, never implicit drafts.

## Handoff and next work

Use approved Canvas concepts for a purpose-built high-quality CMS experience, evaluated against real editorial tasks, not a dashboard clone. 2B: template selection, curated header/footer override interaction, media picker, reusable patterns and listing blocks aligned to Quill/Press. 2C bounded form editing/submissions/delivery status with authorization. Manual focus/keyboard, zoom/reflow, screen reader, contrast, Gutenberg toolbar/iframe and permission/error review still required; no conformance claim. No competing editor, arbitrary theme control or production access.
