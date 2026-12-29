# Mill — Laravel and PostgreSQL

**Owns:** authentication, authorization, typed schema/constraints, immutable revision store, optimistic concurrency, route registry, site snapshots and request/status coordination. Press owns one renderer/filesystem activation; Frame consumes server-authoritative capabilities and API.

## Evidence

- Phase 1 native PostgreSQL suite 7 tests / 103 assertions; actual sessions, revision immutability, optimistic save, authorization and preview/publication/reconciliation separately demonstrated. [Phase 1 evidence](../architecture/phase1-evidence.md).
- Phase 2A candidate: typed page/service/staff/article content, revision-owned path/fields/optional SEO; content list/create/save; protected homepage/fallback/legacy fixture paths, explicit site selection and durable publication status. Native PostgreSQL suite 16 tests / 341 assertions; actual HTTP and browser are separate. Do not infer final combined phase readiness from native results.
- Canonical bytes, versioned schemas, normalized unique paths and revision pointers remain authoritative. Invalid/stale requests cannot implicitly publish or overwrite immutable revisions. UI capabilities are not an authorization boundary.
- First site publication explicitly selects home/fallback and intended saved IDs, subsequent selection preserves other published content. Durable prepared requests may deliberately resume with the same request ID and selection; unknown responses use exact status checks, not new automatic requests.

## Source and reproduction

Baseline [validation](../../app/Domain/Content/DocumentValidator.php), [publication service](../../app/Domain/Publishing/PublicationService.php), [Phase 1 API](../../contracts/phase1-api.md). Candidate ContentTypes.php, RouteRegistry.php and DemoFixture.php under app/Domain/Content; SiteSnapshot.php and SitePublicationService.php under app/Domain/Publishing; controllers, policies and migrations. See [mill-phase2a.md](../architecture/mill-phase2a.md).

Run only a fresh disposable PostgreSQL fixture database: APP_ENV=testing php vendor/bin/phpunit --filter Kern; candidate scripts/test-phase2a.sh native. Real HTTP requires actual local sessions and CSRF enforcement; Laravel test middleware alone does not prove this.

## Handoff and next work

Versioned API response/error shapes and migrations for Quill/Frame/Press/Guard. 2B media/pattern/template-part revision dependencies aligned with one site snapshot; 2C form versions/restricted submissions. Separate DB/filesystem effects and reconcile, not advertise distributed transactional semantics. Canonical import handling, actual independent site isolation, production auth/MFA, backup/restore and portability remain later gates. No arbitrary executable UI extension installs.
