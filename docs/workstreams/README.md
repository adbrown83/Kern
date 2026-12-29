# Shared workstream notes

Keep team-facing handoffs factual and tied to checked-in source, versioned contracts and tests. Update the relevant note on observed outcomes. Do not publish private project records, raw conversations, private worktree paths or credentials.

## Status — December 29, 2026

- **Phase 1 — integrated feasibility demonstrated.** Public source baseline [7cad45ab3e9ba1f7069dcf90498c7387b0e2797d](https://github.com/adbrown83/Kern/commit/7cad45ab3e9ba1f7069dcf90498c7387b0e2797d). The bounded four-block editor saved an immutable PostgreSQL revision, reopened in a fresh session, published approved static HTML/assets and retained exact static bytes when the disposable app/database stopped. [Detailed evidence](../architecture/phase1-evidence.md), [Phase 1 API](../../contracts/phase1-api.md). No production, comprehensive accessibility/security clearance, package release or performance superiority claim.
- **Phase 2A — bounded integrated gate passed.** Expanded curated blocks; typed page/service/staff/article content; immutable route, field and SEO revisions; explicit multi-page site publishing; admin list/create/edit. Integrated real HTTP 976/976, real browser 49/49, native PostgreSQL 16 tests/345 assertions, and exact separate-origin outage checks passed. [Evidence and remaining limitations](../architecture/phase2a-evidence.md). This does not establish complete Phase 2, production readiness, or a binary/package release.
- **Phase 2B1 — bounded integrated gate passed.** Kern Studio list-first native editor, explicit mixed review basket, immutable theme/layout overrides/reset and exact frozen source versions; 116 actual browser, 618 themed HTTP, 612 directory HTTP, 366 generic HTTP, 21 PostgreSQL tests/512 assertions and 38 native registry checks, prior 2A HTTP regression 976 passed and static outage verified. [Evidence and limits](../architecture/phase2b1-evidence.md). Media/menu/query/form and production gates remain future work.
- **Canvas design direction:** Kern Studio selected; [design spec](../design/studio-spec.md) and [scoped visual QA](../design/studio-qa.md). Frame implemented the shell; real fixture parity does not establish finished public theme design.

| Workstream | Evidence boundary | Notes |
| --- | --- | --- |
| Quill | Native editor/source canonical and actual shared theme parity integrated | [Editor](quill.md) |
| Mill | Immutable content/theme/layout data and exact route/publication API; native and real HTTP gates | [Backend](mill.md) |
| Press | Native frozen theme/slot renderer and coherent static release; combined gate | [Rendering](press.md) |
| Frame | Studio list/review/editor and mobile keyboard focus; actual combined browser gate separate from mock checks | [Admin](frame.md) |
| Guard | Independent native/real HTTP/static and real combined browser gate passed | [Acceptance](guard.md) |
| Canvas | Selected Studio direction, accessibility/design review and scoped actual visual QA | [Product/design](canvas.md) |
| Specee | Shared baseline, interfaces, merged acceptance and limits | [Integration](specee.md) |

## Roadmap and scope

| Slice | Goal and boundary |
| --- | --- |
| 2A — typed content and coherent site publishing | Contributor creates/edits approved content, publisher explicitly selects saved revisions; unselected drafts remain private, failed/stale requests fail safely. |
| 2B — starter theme, media and reusable content | Exactly five default starter template roles: **home, page, article, archive, 404**. Developers can define additional templates and bindings through a reviewed manifest; no hard-coded template per content type. Supported theme.json tokens/styles shared by editor/public. Gutenberg-editable header/footer parts use immutable DB overrides, resolving against developer defaults at preview/publication. Add bounded media/renditions, patterns and structured query/listing blocks. See the candidate [theme contract](../architecture/theme-contract.md). |
| 2C — native forms | Versioned definitions/validation, restricted submissions and synthetic notification sink; test stale forms and duplicate/retry behavior. No real payments, arbitrary file uploads or sensitive demo records. |
| 2D — demo and fair benchmark | Complete fictional small-business site and real editorial workflow, comparable cached baseline, measured development/editing effort, resources, release latency and maintenance. No unsupported superiority claims. |
| 3 — hardening and approved pilot | Site isolation, threat model/ASVS, accessibility/security/performance, MFA/roles, observability, updates/rollback, backup/restore, export/portability and operational ownership. Production/pilot and migration require separate approval. |

Defer arbitrary WordPress plugin/theme compatibility, unrestricted code installation, complete commerce, memberships/portals, speculative marketplace and fleet dashboard until demonstrated need. Public source is not an approved maintainer binary/package release.

## Handoff checklist

Commit small, coherent changes locally often and publish frequent reviewed/sanitized source-only WIP checkpoints to each named public workstream branch; no force-push or raw local histories, secrets, logs or generated assets. Clearly label unverified behavior. Dev receives reviewed integrated increments, main is release-only. Record starting revision, owned paths, interface assumptions/changes, fixtures, exact observed commands/results and remaining gaps. Prefer repository-relative references and verified public commit links to unnecessary duplication. Follow [AGENTS.md](../../AGENTS.md); update this index only when a gate is verified.
