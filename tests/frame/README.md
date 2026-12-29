# Frame Phase 2A verification

This is a **synthetic API browser smoke**, not a substitute for Guard's actual
Laravel/PostgreSQL/Press integrated suite. It serves the real built React/Gutenberg
bundle (not a fake editor) on a fresh loopback HTTP server. Every API response is
made from synthetic in-memory fixtures. External requests are blocked. No
credentials, actual database, actual public release or client data are used.

## Run
From a clean checkout with the locked frontend dependencies:
- `npm run typecheck`
- `npm run test:admin`
- `npm run build` (Vite reports existing large Gutenberg chunks/directive warnings)
- `node tests/frame/content-ui-mock.mjs` with Playwright + Chromium available.
  For an alternate authorized test-only browser toolchain, set
  FRAME_PLAYWRIGHT_MODULE, FRAME_CHROMIUM_ARGS_MODULE (optional), FRAME_CHROMIUM_BIN.

The browser smoke verifies:
- Content list keyboard skip link, type navigation, empty state, create required
  service fields, editable path suggestion, exact revision route.
- Real Gutenberg final keystroke is included in saved canonical markup;
  changed typed fields, path and SEO are included in the same optimistic snapshot.
- First site publish requires explicit homepage and /404 selection, other drafts
  remain unselected, preflight 422 is a known rejection with safe retry; durable pending requests explicitly resume with the same request ID and exact approved selection (including across navigation). Protected routes are read-only.
- Exact saved revision preview, and single-item publish selects only that revision.
- 409 retains local unsaved field value and blocks overwrites/publish.
- Capability-gated content create and publish affordances, no page-level mobile
  overflow at 390 CSS pixels, no browser page errors/nonlocal requests in smoke.

The state suite also verifies path, type fields, SEO mismatch rejection,
post-save edits remaining dirty, unsupported blocks and pending/unknown
publication behavior.

Still required after merge: actual backend auth/CSRF/no-store and typed schema
validation; exact revision API/store; live site release/map and failure isolation;
actual preview renderer; manual keyboard toolbar/iframe, focus, screen reader,
contrast and reflow QA. No WCAG compliance claim. Native forms, improved
media/patterns, deletion/restore and site navigation editing are separate slices.
The Phase 1 fixture editor route remains supported at /admin/fixture.


## Studio Phase 2B1 browser smoke

Run `node tests/frame/studio-ui-mock.mjs` after building the real frontend.
It uses a loopback-only synthetic same-origin API and 125 fictional page records.
Verify actual browser search across pages, server-driven paging, exact selected
revisions across pages, explicit review, unselected draft retention, native
Gutenberg editing and save, back-link query/focus restoration, and no page-level
overflow at 390 CSS pixels. The compact inspector opens with focus on its
heading and returns focus to its initiating toggle. The default synthetic registry exposes only Pages and Articles; an invalid/unregistered type falls back to Pages. Explicit demo opt-in registers Service, Staff and an unrelated Case study schema with developer-defined field names, labels and a path prefix. Create, edit, clear an optional field (omitted on save), and reopen that custom record; a first release then selects exact homepage/fallback, service/staff/article/case study and a header override for a deliberately chosen newer theme version across type and layout navigation; after activation, the mounted directory previews and reviews a new content-only selection using that exact active version (not its prior boot version); the stale original saved revision
blocks review (not silently replaced) and an unselected service remains private. An inactive historical custom-record descriptor remains readable without create/edit/publish controls. Optional FRAME_SCREENSHOTS points to a disposable
directory outside this checkout; screenshots are not required or committed.
This shell smoke does not exercise the actual database, publication engine,
layout source/reset API, context integrity or theme fidelity. Guard's merged
acceptance owns those checks. Earlier Phase 2A script records the prior shell
and is intended for the Phase 2A checkpoint rather than this Studio UI.
