# Specee — integration lead

**Owns:** shared baseline and interfaces, branch/lockfile coordination, review, merged candidate acceptance and phase decisions. Workstreams own complementary pieces; storage, routes, block grammar, theme tokens and publication must agree.

The verified public Phase 1 source baseline is [7cad45ab](https://github.com/adbrown83/Kern/commit/7cad45ab3e9ba1f7069dcf90498c7387b0e2797d). Bounded feasibility was demonstrated; see [evidence](../architecture/phase1-evidence.md). Phase 2A is a candidate, scoped workstream/partial integration evidence available, combined acceptance in progress. Incorporate Mill's actual API, Quill's single editor, Frame's interaction and Press's release engine; Guard independently verifies the actual flow.

## Integration checklist

- One source repository and agreed base with scoped branches, reviewed merges and shared locks/config. Commit locally in small increments and review/sanitize frequent public source-only WIP checkpoints on each named workstream branch. No raw private histories, paths, logs, secrets, generated assets or force-push. Dev receives reviewed integrated increments; main is release-only. Preserve license obligations and dependency provenance.
- Stable IDs, immutable revisions, fail-closed validation, deterministic render contract, exact selected publish request and authoritative status. Prior release remains live on failure.
- Retain shared fixture/tests, pinned packages, reviewed migrations and reproducible checks. Run native, actual HTTP/session, real browser and separate-origin static tests using fresh disposable seeded fixtures as required. Record failures and skips.
- Review cross-workstream interface changes with affected owners. Review Canvas design concepts before Frame implementation; do not widen current acceptance. No private material/public credentials or production use without separate authorization.
- Use [workstream index](README.md), [phase evidence](../architecture/phase1-evidence.md) and [source-release readiness](../architecture/source-release-readiness.md) for shared status; declare completion only after verification.

Next: Phase 2B versioned theme contract and bounded media/pattern/listing, 2C native forms, 2D fictional demo/measurement, 3 hardening and approved pilot. No package release, broad migration, unrestricted extension marketplace or fleet dashboard implied.
