# Kern engineering guide

Kern is a standalone Laravel/PHP, PostgreSQL and curated React/Gutenberg CMS prototype. Public delivery uses HTML and approved assets where practical; narrow dynamic services follow where required. Developers control themes, while editors have a familiar and accessible experience. A working prototype is not production readiness.

## Working agreement

1. Read [README](README.md), the [workstream index](docs/workstreams/README.md), relevant architecture/design documents and the versioned contract before changing code.
2. Specee is the integration lead. The other named workstreams have independent ownership but build **one integrated application**, not independent products.
3. Start from an agreed base in separate branches/worktrees. Commit small, coherent changes locally often, not just at milestones. Make work visible through frequent **reviewed, sanitized, source-only WIP checkpoints** on the workstream's named public branch. Never publish raw private histories, paths, credentials, logs, client data, screenshots, installed dependencies or generated build assets; do not force-push. Label WIP and unverified behavior clearly. Record owned paths, contract changes, commands, observed outcomes and known gaps. Do not mutate another workstream's working tree.
4. Shared APIs, block grammar, theme tokens, cross-module migrations, lockfiles, root build configuration and CI need integration review. Resolve interface differences before implementing against them. Keep one editor, one renderer and one canonical body format.
5. Use pinned dependencies and disposable synthetic fixtures. Never commit private client/user data, credentials, local configuration, installed dependencies, DB dumps, compiled bundles, raw logs or private screenshots. Engineering work does not authorize production changes, external communications or deployment.
6. Test via actual editor/visitor entry points. Distinguish unit/isolated/mock evidence from real integrated results. Fail closed on unsafe inputs or ambiguous state, retain previous live bytes on failure, and record failed/skipped checks.
7. Review scoped diffs and run combined acceptance on the merged candidate before calling a phase complete. Public dev receives reviewed integrated increments through genuine reviewed pull requests; main is release-only. Workstream checkpoint publication is not an integration merge, package release or deployment. An unsafe dependency, format incompatibility, failed gate or expired spike budget is a review point, not permission to widen scope.
8. Retire completed remote workstream branches only after their reviewed source commits are reachable from the current public `dev` head, their work is genuinely integrated, and combined acceptance passes. Record the milestone commit and evidence; reread the remote branch head and verify ancestry before closure/deletion. Preserve reachable history and milestone references. Never delete active, unmerged, newly advanced, `main`, or `dev` branches; never force or rewrite history. The repository owner enabled automatic PR head-branch deletion; verify the result after a successful merge. A combined PR can auto-delete only its own head, not incidental workstream refs or earlier branches. Never claim branch closure without confirming the remote reference and reachable reviewed history. If authenticated deletion is unavailable, record the blocker and leave the ref intact.

## Workstreams

| Name | Ownership | Handoff |
| --- | --- | --- |
| [Quill](docs/workstreams/quill.md) | Gutenberg integration, curated blocks, canonical serialization | Actual editor-generated fixtures, round-trip evidence, dependency/style requirements |
| [Mill](docs/workstreams/mill.md) | Laravel/PostgreSQL, immutable content/revisions, policies and APIs | Schema/API contract, migrations, native feature results |
| [Press](docs/workstreams/press.md) | Safe renderer, theme runtime, coherent publication | Renderer output/fixtures, release manifest, activation/failure evidence |
| [Frame](docs/workstreams/frame.md) | Admin implementation, editorial interaction and state | Single-editor UI, typed fields/routes/SEO, exact publication selection and browser tests |
| [Guard](docs/workstreams/guard.md) | Independent security, QA and acceptance | Real API/DB/browser/static-origin checks, negative corpus and reproducible results |
| [Canvas](docs/workstreams/canvas.md) | Product/design direction and UX critique | Approved IA, interaction, visual and accessibility concepts for Frame to implement |
| [Specee](docs/workstreams/specee.md) | Integration and phase decisions | Shared baseline/contract, review, combined gate and limits |

Canvas is a newly added design workstream. Read approved design documents when present, and check the proposed interaction with Frame and the relevant engineering owner before implementing. Do not change the current acceptance gate for an unapproved redesign.

## Core interfaces and release discipline

- A revision stores canonical Gutenberg markup; derived safe rendering never overwrites the original. Server-side validation remains authoritative.
- Draft, authorized no-store preview and published visibility are separate. Explicitly select saved revisions for publication, verify active request/release identity, reconcile uncertain outcomes and keep the previous coherent release on failure.
- Treat stored content as untrusted. Site-specific runtime/database/storage identities; no arbitrary executable UI plugins, public admin routes or unrestricted fleet control.
- Load the same versioned theme tokens/CSS in the actual editor canvas and public renderer. Curated developer-reviewed components with accessibility QA.
- Follow GPL-3.0-or-later first-party licensing, retaining upstream notices, versions and provenance. Review [dependency obligations](docs/architecture/dependency-license-review.md), [upstream notices](docs/architecture/upstream-notices.md), [source release readiness](docs/architecture/source-release-readiness.md), [LICENSE](LICENSE) and [NOTICE](NOTICE.md). Public source development does not establish package/binary distribution clearance.

## Phase status

Verified public Phase 1 source baseline: [7cad45ab](https://github.com/adbrown83/Kern/commit/7cad45ab3e9ba1f7069dcf90498c7387b0e2797d). Phase 2A's bounded integrated gate passed; see [evidence and limitations](docs/architecture/phase2a-evidence.md). The bounded Phase 2B1 theme/layout and Studio gate passed; see [B1 evidence](docs/architecture/phase2b1-evidence.md). Phase 2B2 media/menus/patterns/listings, 2C forms, 2D representative site/benchmark and Phase 3 hardening remain future work, not approved for production. See the [workstream index](docs/workstreams/README.md).
