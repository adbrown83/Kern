# Phase 2A bounded integrated acceptance — December 29, 2026

Phase 2A is a demonstrated **local source prototype**, not the complete Phase 2 roadmap, a production deployment, security/compliance certification, or a comparative performance win. All tests used synthetic data, a freshly seeded disposable PostgreSQL database, a separate loopback admin origin, a manifest-aware static origin, and real browser contexts. No external service, production data, or WordPress runtime was needed.

## Verified final combined evidence

| Suite | Observed checks |
| --- | --- |
| Native Laravel/PostgreSQL and HTTP kernel | 16 tests, 345 assertions, zero failures; includes all original 7 Phase 1 feature tests |
| Actual HTTP integration | 976 checks, zero failures, 3 separately scoped gaps |
| Actual Chromium editor/admin/public integration | 49 checks, zero failures, 3 separately scoped gaps |
| Press Phase 1 renderer | 64 passed |
| Press expanded renderer | 84 passed |
| Press complete site publication | 70 passed |
| Manifest-aware independent static HTTP | 26 passed |
| Guard original/expanded renderer corpora | 44 and 138 passed |
| TypeScript and admin/editor history tests | Typecheck, 17 tests, build passed |
| Static independent outage | Complete active manifest HTTP status, Location and payload digests identical with real PHP admin and PostgreSQL stopped: 18 actual HTTP-suite tuples, 19 actual UI-suite tuples |

PHP 8.4.29, PostgreSQL 17.12, Laravel 13.49.0, Node 24.24.0, npm 11.21.3, pinned Gutenberg npm packages, Playwright Core 1.66.1 and local Chromium 158.0.8127.0 were observed. Original upstream PHP Gutenberg parser source hashes verified. No dependency versions changed in the app lockfiles; the separately pinned test-only browser lock is not an application runtime dependency.

The final real UI run created typed service/staff records, edited and saved expanded stock blocks including actual keyboard/clipboard/history interactions, reopened exact immutable bytes in a fresh authenticated session, displayed deliberately noncanonical original source read-only, made explicit corrective revision without losing history, published exactly the twelve selected demo revisions and then one selected service. Private and unselected drafts remained unexposed. It confirmed identical public/authorized preview main markup and the computed bounded 48px spacer under the preview CSP, keyboard skip-link target focus and no page-level horizontal overflow at 390px. A subsequent valid-syntax unresolved-link publication produced a genuine durable 422 failure receipt, left prior live bytes untouched and was accurately represented as failed in the UI rather than unknown/preflight. No unexpected page errors, invalid-block warnings or external requests were seen in the accepted flow.

Actual HTTP tests covered security and CSRF denials, typed content and immutable exact revision requests, rejected unsafe/unsupported block corpus, route collision/reserved-path denial, explicit selection, preview privacy, SEO noindex/canonical/sitemap rules, true 301/404 status, multi-rename redirect consolidation, explicit archive, failed full rebuild preserving prior live output, rollback and unrelated-draft exclusion. Native PostgreSQL tests covered immutable revision trigger/FKs, stale conflict, retained route reclaim-then-move, invalid-input no-row behavior and active filesystem manifest→DB pointer reconciliation. The site artifact restore independently recovered 16 exact artifact hashes and 26 static HTTP checks; this is not a PostgreSQL backup/restore drill.

## Reproduce locally

Install application locks and build as described in [README](../../README.md); install the separate pinned [browser test tooling](../../tests/browser-tools/README.md). Run the fresh disposable commands independently:

- `scripts/test-phase2a.sh native`
- `scripts/test-phase2a.sh http`
- `scripts/test-phase2a.sh ui` (optionally `GUARD_TEST_CLIPBOARD=1` with compatible controlled browser; tested enabled)
- `npm run typecheck`, `npm run test:admin`, `npm run build`
- `php tests/PressSpike/run.php`, `php tests/PressPhase2/blocks.php`, `php tests/PressPhase2/site.php`; pass the printed private PUBLIC_ROOT to `python3 tests/PressPhase2/static-http.py PUBLIC_ROOT`
- `php tests/guard/renderer-corpus.php`, `php tests/guard-phase2/renderer-phase2.php`

Test scripts keep temporary synthetic runtime results and credentials private and out of Git. No generated app bundle, browser binary, screenshot, test database, runtime output, or active release is distributed in the source snapshot.

Observed on one final synthetic run, first site's UI activation took about 413 ms; selected service about 807 ms; editor ready samples roughly 1.8–2.4 seconds; public expanded service 2,328 transferred HTML bytes, local navigation TTFB 4–6 ms. These are single loopback observations, not load, CDN, production, accessibility or comparative baseline measurements. Admin build output around 4.01 MB JS raw (1.02 MB gzip), 316 KB CSS raw (41 KB gzip), plus 13.99 MB vips and 384 KB video workers; generated workers were not needed/fetched for the tested editor flow and remain a source/binary distribution review item.

## Explicit gaps and next gates

The HTTP suite's three separate gaps (browser recovery/keyboard, native DB/release/race and outage/backup) were covered by the relevant browser/native/release/outage suites except full DB backup/restore. The browser suite's three remaining scoped gaps: automatic user-facing noncanonical migration/recovery, full WCAG/manual assistive-tech/multiple engines and comparable maintained baseline benchmark, and dedicated archive/rollback UI (API/native verified). The read-only original-content recovery/corrective revision flow is proven, not a general migration/import policy. Production threat model, independent per-site isolation, authenticated manifest protection, exact real mutable theme/assets versioning, visibility/authorization, queue/recovery/update/backup/restore, deployment and client pilot remain future work.

2B develops starter themes, template/part overrides, media, patterns and structured query/listings. 2C forms and synthetic delivery; 2D complete demo and fair comparative testing; 3 production hardening and explicitly approved pilot. Canvas design direction is a separate follow-on, not a claimed implementation. The public source checkpoint does not release compiled JS/CSS/WASM or other binaries; review exact shipped artifacts and original licenses before any maintainer binary/package distribution.
