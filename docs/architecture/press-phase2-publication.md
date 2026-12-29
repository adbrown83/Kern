# Press: Phase 2A full-site publication

Local engineering checkpoint from the exact public Phase 1 prototype commit. This is a disposable synthetic-site proof, not an approved client deployment.

## Frozen snapshot and one publication engine

The authorized application freezes schema_version 1:

- origin: deployment-controlled HTTPS origin, never inferred from request Host.
- site_title: bounded text.
- items: each selected published revision or explicitly authorized candidate only: id, type (page/service/staff/article), revision_id, title, normalized path, canonical block body, contract_version (1), typed fields (retained in the database snapshot, not interpreted here), locale, optional seo {title, description, canonical_path, noindex}.
- navigation: approved ordered label/path pairs to active routes only; no fallback, draft or missing targets.
- redirects: explicit source/destination/status=301 pairs, with unique unused source and existing active destination. No chains or loops.
- Homepage / and reserved /404 fallback page are mandatory. Paths are lower ASCII alphanumeric/dash segments, at most eight segments and 200 bytes, no trailing slash except /, encoding, traversal, query, fragment, ambiguous slash or reserved system namespace. Route artifact path is generated, never caller-supplied. The real fallback artifact is 404.html, not a routable 200 page.

SiteReleasePlanner validates that exact snapshot and builds the public HTML routes, route and redirect map, revision map, robots.txt and sitemap.xml. Canonical path defaults to self; an optional override must point directly to an existing indexable self-canonical route; its source is omitted from the sitemap. Noindex pages remain published but are omitted from the sitemap (not access control). Fallback always noindex with no canonical. The site shell escapes metadata and navigation, derives canonical origin only from saved config, and invokes the same BlockRenderer as edit validation and preview. SiteReleasePlanner::preview($snapshot, $path, $mediaMap, $trustedThemeCss) uses the identical document shell and content-hashed stylesheet.

StaticReleaseStore retains the tested Phase 1 one-page methods and the single site-scoped request lock, staging verification, latest-request compare and atomic symlink activation:

- publishSite(requestId, snapshotId, snapshot, approvedMediaMap, mediaBytesByPath, trustedThemeCss)
- prepareSite(...) / activate(requestId, releaseId) for deterministic test/verified prepared requests.
- active() returns the active full-site manifest, including snapshot_id, items keyed by path with exact id/revision_id/type/locale/contract_version, routes keyed by path with status/artifact/canonical_url/indexable, redirect source->status/location, fallback, snapshot SHA, complete artifact hashes and asset hashes. Only active symlink/manifest is authoritative; candidate request release_id does not prove publication.
- releaseManifest(releaseId) permits lookup of previous active or superseded full-site manifests only, with verified checksums and prior activation evidence. Unknown or never-active targets rejected.
- rollbackSite(requestId, sourceReleaseId) makes a **new** immutable request and release from the entire verified prior artifact/revision/route map. No re-render against current mutable database/theme; caller reconciles published pointer projection from active manifest. Drafts and live/form data are not reverted.
- status(requestId), latest() reconcile exact active manifest after an interrupted state write and repair its historical activation receipt. No cross-system database/filesystem atomicity claimed. abandonInterruptedBuilding(requestId) is explicit recovery **only** when the caller holds exclusive authority and knows no live builder remains; it marks a still-building request failed, never promotes it or silently replays changed bytes. An abandoned builder cannot promote after that terminal state.
- Same request ID replays exact immutable snapshot; conflicting identity/fingerprint rejected. Stale prepared requests cannot activate over a later authorized request. Failed, unsafe or checksum-invalid build/activation leaves the previous public bytes. Exact file set verified, including unexpected files/symlinks.

## Verified locally

From repository root with native PHP 8.4.29 and Python 3, using the Phase 1 pinned official parser and existing trusted theme/approved synthetic PNG:

    export KERN_PRESS_RUNTIME_ROOT=/path/to/disposable/writable/scratch
    php tests/PressPhase2/site.php
    python3 tests/PressPhase2/static-http.py /path/from/PUBLIC_ROOT
    # For continued disposable browser/API integration, use loopback-only serve mode:
    python3 tests/PressPhase2/static-http.py /path/to/release/root --serve 0
    php tests/PressSpike/run.php

70/70 native site publication tests passed (including explicit focusable skip-link main target). The fictional site has 12 mapped items including home, about, nested services, staff, news, contact, canonical override and noindex variants, and fallback. Checks resolved paths, safety, route/redirect collisions, canonical/SEO and navigation, preview/public same bytes, full snapshot activation, explicit revision map, stale/idempotent requests, unsafe/extra artifact failures, interrupted-state recovery and verified rollback. Prior Phase 1 acceptance suite still 64/64.

26/26 loopback HTTP checks passed with a manifest-aware static origin test harness: actual HTTP 200, single-hop 301 with Location, true 404 (including reserved /404, missing/draft paths, direct index/manifest, route aliases/traversal and absent assets); sitemap/robots, content-hashed CSS and PNG with correct MIME/digests; HEAD without body; no untrusted Host influence. No database or PHP server needed for those HTTP requests. A bare directory/file server is not expected to understand the generated redirect/status map. The loopback Python harness serves the exact active release and is not a production deployment. Reusable serve mode prints its loopback address; verified HTTP 200 with an active release and safe HTTP 503 before first activation.

## Limits

- External deployment adapter/web server must consume one coherent release route map and public root; test actual Nginx/CDN semantics, privileges, no-store/private preview, cache transition, old asset retention and operational recovery before client use. No distributed/global atomicity, power-loss durability or automatic orphan-stage cleanup claimed.
- **Phase 3 operational security gate:** the prototype trusts its private app-only release root. Plain artifact hashes detect corruption relative to the recorded manifest; they do not authenticate a manifest against a process able to rewrite both manifest and artifact digests. Bind the manifest digest to an independent durable approved request/receipt (and use authenticated/signed manifests where required), enforce publisher-only root permissions, and test manipulated manifest rejection at activation/rollback, status reconciliation and production origin verification. Do not call checksums signatures or claim protection against privileged local compromise.
- Mill owns database frozen snapshot authorization and pointer projections, exact requested revision map, advisory lock, API status/rollback and permissions. Full integrated Laravel/PostgreSQL/browser acceptance still required.
- One approved original 64x64 synthetic PNG only; arbitrary uploads, media derivatives, forms, dynamic lists/search, runtime requests, schemas/relationships UI and custom block marketplace are deferred. The full site is static synthetic data, not a fully functional application.
- No external service contact, production data, push, code deploy or repository setting change.
