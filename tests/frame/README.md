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

## Media B2a browser smoke

The library and native single-image picker share the same validated media API
adapter. Media belongs to the authenticated site, and the picker only allows
active images. It does not edit bytes, delete assets, alter existing per-block
alt text or change a public release. Uploaded assets are initially private;
Press and Mill own the real immutable storage, rendition, authorization and
publication contract. Layout/part upload selection is out of scope.

With root locked frontend dependencies and the pinned test-only browser tools
installed (see `tests/browser-tools/README.md`), run:

```sh
npm run typecheck
npm run test:admin
npm run build
npx --no-install vite build --config tests/frame/vite.media.config.ts
node tests/frame/media-ui-mock.mjs
```

The fixture build lives inside the ignored `public/build/media-picker-test`
directory and is not an application entry or production asset. The synthetic
loopback HTTP API generates tiny PNG bytes in memory; no test image files,
archived screenshots, executable browser or runtime artifacts belong in source.
Optional `FRAME_SCREENSHOTS` points to a disposable directory outside the
checkout for visual inspection.

Actual Chromium exercises 125-image pagination and search, grid/list
selection, fresh deployment upload limits before multipart POST (including stale lower caps, malformed direct/list response and no POST on failure), authenticated multipart XHR upload/status, rejection, dedup with
retained metadata, uncertain response followed by explicit refresh, retirement
and role-aware controls, malformed nonlocal asset-path rejection plus exact primary/companion DTO validation (small originals with zero companions, larger originals with exact ordered widths, reject missing original digest, duplicated primary, missing companion, ratio and order faults), active-only
picker and retired-selection race rejection, explicit selection, parent and
same-origin iframe trigger focus restoration, 390px no page overflow, mobile
details focus/return, and visible skip link/target without grid reflow. This
isolated smoke is not evidence of actual image decoder safety, real PostgreSQL
or file storage, stock Gutenberg Image insertion/replacement, public asset
reachability, rendition parity, rollback or outage behavior. Quill, Press, Mill
and Guard test those real contracts in the merged disposable runtime.


## Second managed Image gate — actual compact Studio keyboard UX

Run `node tests/frame/image-controls-ux.cjs` against a **fresh disposable
core-only actual runtime**, with the same test-only actor, local database
(`kern_test`), loopback admin origin, primary fixture and pinned browser
toolchain used by the Guard media suite. The runner requires
`GUARD_DISPOSABLE=1`, `DB_DATABASE=kern_test`, `GUARD_ADMIN_ORIGIN`,
`GUARD_EDITOR_PASSWORD`, and `GUARD_MEDIA_FIXTURE_ROOT`. It must never be
pointed at a shared or customer site. The fixture is synthetic; the upload,
content save and native Image controls are actual application paths.

From an explicitly selected native Image, exercise real Tab and stock toolbar
roving focus at 390 and 320 CSS pixels, preset aspect ratio, scale, width,
height, two-axis focal inputs, caption, exact save/reopen and picker
cancellation. No forced focus into native controls, no relaxed horizontal
viewport assertion, no whole-page overflow, and no change to library metadata
from per-use edits. Optional `FRAME_IMAGE_UX_SCREENSHOTS` stores private
diagnostic screenshots outside source. This runner does not claim a complete
keyboard-only journey from login, WCAG certification, renderer/public
geometry, permissions, publication or outage acceptance; Guard owns those
separate actual-runtime checks.


## Gallery ordered picker

The same managed media picker supports a native Gallery's bounded new-image
selection. Existing IDs (including repeated or retired occurrences) count
against the 12-child bound but are never returned as new picks; the editor
owns exact append to existing native children. The mock harness verifies
paging/search retention, explicit order and keyboard buttons for new picks,
removal, active/current ID and source rechecks before any callback,
retirement-race refusal without partial insert, count and cap, 320px reflow,
append-only output and cancellation focus. No new bulk-upload or stock
Gallery editor behavior is asserted by this synthetic API test. The
actual integrated UI/renderer gate verifies native Gallery persistence,
duplicate-child preservation, controls and matched public geometry.
