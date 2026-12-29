# Guard — independent QA and security acceptance

**Owns:** reproducible testable gates, negative corpus and independent checks of actual API/auth/database/browser/public release, failure recovery and outage evidence. Verify merged behavior rather than trust workstream reports.

## Baseline and current gate

Phase 1 bounded combined gate passed: independent renderer corpus 44/44, actual session/HTTP checks 149/149 with three separately covered skips, actual Gutenberg save/reopen/publish and separate-origin exact-byte outage proof when app/database stopped. [Full Phase 1 evidence](../architecture/phase1-evidence.md), [acceptance matrix](../../tests/guard/ACCEPTANCE.md).

Phase 2A bounded integrated gate **passed**. Expanded independent renderer 138/138, site 70/70, manifest static HTTP 26/26, artifact-only restore exact 16 hashes plus 26/26 HTTP; merged native 16 tests / 345 assertions, actual HTTP 976/976 with 3 separately scoped gaps, actual real browser 49/49 with 3 scoped gaps. Complete active manifest status, Location and content digests remained identical (18 HTTP and 19 UI response tuples) with actual disposable app/database stopped. Actual browser confirmed safe noncanonical preservation and corrective immutable revision; full automatic recovery/import UX remains unimplemented. No full Phase 2, production, security, WCAG, comparative benchmark or database backup conclusion. See [Phase 2A evidence](../architecture/phase2a-evidence.md).

## Source and reproduction

[Baseline corpus/fixtures](../../tests/guard/fixtures/), [acceptance matrix](../../tests/guard/ACCEPTANCE.md); commands in [Phase 1 evidence](../architecture/phase1-evidence.md). Candidate [acceptance](../../tests/guard-phase2/ACCEPTANCE.md), renderer-phase2.php, http-phase2.py, ui-phase2.cjs, restore-artifact.py under tests/guard-phase2; pinned local browser setup [README](../../tests/browser-tools/README.md). Candidate runner scripts/test-phase2a.sh native, scripts/test-phase2a.sh http, scripts/test-phase2a.sh ui on fresh disposable synthetic runtime. Use only isolated local fixture credentials/loopback origins.

## Handoff and next work

Record checks on exact current source: real typed creation/edit/save/reopen, expanded actual blocks, undo/redo/clipboard and exact noncanonical preservation, protected role/API/CSRF, authorized no-store preview, explicit publication without private draft leak, route status/redirect and asset digest, renderer rejection/stale worker/replay/failed publication, independent static outage. Log skipped cases as unverified or separately covered. Frame synthetic browser and native results supplement, not replace, real integrated acceptance.

2B adds template-part/override, theme token, pattern/media/listing and release dependency tests; 2C form version, validation, authorization, duplicate/retry and synthetic delivery. 2D measured comparison on comparable fixtures. 3 threat model/ASVS, independent security/accessibility/operations, actual isolation/recovery and DB backup/restore. No real external submissions, production credentials or private client data.
