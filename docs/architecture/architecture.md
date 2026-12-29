# Kern architecture

Kern is a website-first CMS that uses the standalone Gutenberg editor rather than the WordPress application runtime. The objective is to combine familiar block editing with a small, developer-controlled platform for building and maintaining websites. It is not a drop-in replacement for WordPress themes, plugins or the entire WordPress feature set.

## Delivery status

| Milestone | Scope and status |
| --- | --- |
| Phase 1: independent editor and renderer | **Tested feasibility.** A four-block authenticated React/Gutenberg editor, Laravel/PostgreSQL immutable revisions, safe PHP rendering and static public delivery operated without WordPress. See the [actual acceptance evidence](phase1-evidence.md) and [Phase 1 API](../../contracts/phase1-api.md). This is the bounded public development source snapshot, not production approval. |
| Phase 2A: multi-page publishing foundation | **Bounded integrated 2A gate passed.** Typed pages, services, staff and articles; an expanded curated block subset; normalized routes, redirects, SEO, immutable full-site snapshots, static delivery and coherent rollback. The disposable integrated candidate passed 49 actual browser checks, 976 actual HTTP acceptance checks and 16 native tests (345 assertions), after correcting integration defects. See [Phase 2A evidence](phase2a-evidence.md). No complete Phase 2, production or package/binary release approval. |
| Phase 2B1: theme/layout and Studio | **Bounded integrated B1 gate passed.** Five starter template roles, immutable shared-part/template overrides and exact reset, versioned vetted developer assets, compatible typed bindings, verified native editor context, explicit mixed content/layout review and rollback. Actual 116 browser, 618 theme HTTP, 612 directory HTTP, 366 generic HTTP, 21 native PostgreSQL tests/512 assertions and 38 native registry checks; prior 2A HTTP regression passed. [Evidence](phase2b1-evidence.md). |
| Phase 2B2: media and reusable content | **Three bounded B2a media increments passed.** Installation-local library, native Image upload/picker/replacement, per-use alt/decorative, caption, finite aspect/fit/focal/pixel dimensions, responsive selected immutable assets, configured lower intake caps and rollback. [First evidence](phase2b2a-evidence.md), [second evidence](phase2b2a-image-controls-evidence.md) and [Gallery evidence](phase2b2a-gallery-evidence.md): native ordered Gallery with independent repeated Image occurrences and exact frozen versioned core CSS. Other media/uploaded shared layouts, editable menus/internal-link picker, synced patterns and structured content-listing/query blocks remain separate planned increments. |
| Phase 2C: native forms | **Planned.** Form definitions/versions, submission storage, authenticated inbox, notifications, conditional logic and spam controls. The form-builder scope still needs an explicit decision; test with synthetic submissions and an email sink. |
| Phase 2D: complete fictional website | **Planned.** Build and operate a complete representative site across developer, editor and publisher workflows; test accessibility, comparable performance and development/maintenance effort rather than assuming architectural benefits. |
| Phase 3: production-capable pilot | **Future; not approved for deployment.** Complete security/operations gates, isolation, deployment, backup/restore, upgrades, monitoring and an expressly approved limited pilot. |

The milestone boundaries are gates, not release dates. Features described as planned in this document are not claims about current implementation.

## Engineering and design ownership

The integration lead owns shared contracts, merge order and milestone gates. The named workstreams are Quill (Gutenberg editor/compatibility), Mill (Laravel/PostgreSQL and APIs), Press (renderer/publication), Frame (admin UI implementation), Guard (independent security and QA), and Canvas (independent design direction and critique).

Canvas is the newly introduced design workstream for upcoming theme/editor and administrator experience: propose information architecture, visual system, editing workflows and UX acceptance criteria before implementation; critique integrated designs independently. Frame retains responsibility for the actual admin interface and design implementation, working against the agreed editor/API/theme contracts. Design proposals are not production implementation evidence or a completed Phase 1/2A technical result.

### Visible engineering checkpoints

Publish frequent, small, coherent source-only checkpoints on separate visible workstream branches, including useful work in progress. Label WIP and state what was actually tested, what remains incomplete and which interfaces are still provisional. Workstreams own their branches; never force-push or rewrite published history. Coordinate changes to shared contracts, dependencies, migrations and build settings before integrating.

Before each public update, inspect the exact changed files, commit metadata, source tree and history being conveyed. Remove private paths/identifiers, credentials, client data, private notes, database dumps, generated runtime output, installed dependency trees and compiled artifacts from the publication payload; use intentionally synthetic fixtures and preserve original upstream notices. Reproduce applicable focused tests, or mark the checkpoint unverified.

- Workstream branches: public-safe development checkpoints, not release/support claims.
- `dev`: reviewed integrated increments only, including independently reviewed documentation-only changes where no feature code is implied. Test the merged candidate and record the corresponding evidence.
- `main`: reviewed release-only changes after the relevant acceptance and release gates. No unreviewed feature work or WIP.

A public source checkpoint is not a maintainer packaged/binary or production deployment approval. Distribution still follows the project's license and original upstream notices; the current source-only development policy does not impose additional restrictions on recipient rights.

## System design

~~~mermaid
flowchart LR
    Editor[Editor / authorized administrator] --> Admin[Laravel admin + React Gutenberg]
    Admin --> DB[(Site PostgreSQL)]
    Admin --> Assets[Site media + reviewed theme]
    DB --> Frozen[Authorized immutable snapshot]
    Assets --> Frozen
    Frozen --> Render[Shared PHP renderer]
    Admin -->|Authorized preview| Render
    Render --> Release[Versioned static release]
    Release --> Origin[Public origin / optional CDN]
    Visitor[Website visitor] --> Origin
    Visitor -->|Scoped dynamic routes only, later| Services[Restricted runtime modules]
~~~

**Admin and data.** Laravel provides the authenticated administrative application, versioned API, authorization, database transactions and background work; PostgreSQL stores content, revisions, relations and site-owned records. The Gutenberg editor runs in React/TypeScript. Exact dependency versions are pinned in the lockfiles. The Phase 1 evidence records the tested PHP/Laravel/PostgreSQL/Node and Gutenberg versions, not a permanent version-support promise.

**Static-first delivery.** The public website serves generated HTML, content-hashed CSS and assets. It does not load the administrative editor or depend on the admin application's database for ordinary published pages. Phase 1 verified the public HTML and image still served while the disposable PHP application and PostgreSQL processes were stopped. Dynamic functions such as form submissions, search and future transactional features require narrowly scoped Laravel routes, separate authorization and cache policies; they must not turn the whole site into a privileged dynamic origin.

**Independent sites.** The target deployment is a standalone application, credentials, database identity, storage, release root and backup history per site. Multiple installations may share appropriate infrastructure without sharing a privilege boundary. A future optional management plane may observe health/version/release state and control reviewed rollout waves; it must not be required for public site operation or provide arbitrary remote execution. Ordinary deployment and monitoring tools precede any custom fleet dashboard.

## Installation and first-run provisioning

The approved future [secure installer](product-scope.md#6-secure-first-run-installer) provides a browser wizard and authorized CLI using a common idempotent service, infrastructure/security preflight, operator-generated short-lived single-use setup token, concurrency lock and explicit initial approved release. Web setup disabled by default, never a first-visitor claim; disable it after first administrator creation and use authorized CLI for recovery. Serve only Laravel's `public/` directory; private configuration and storage remain outside public reach. Normal installation stays Page/Article and five template roles, no demo data; only reviewed deployed optional modules are selectable. This is a pre-pilot requirement, not present implementation.

## Content, Gutenberg and themes

- Use the supported Gutenberg serialized document (HTML with block-comment delimiters, attributes and nesting) as canonical content. Store the validated original bytes in immutable revisions. Derived parsed references, search text and safe output are not competing sources of truth. The PHP block parser separates structure; it is not an HTML sanitizer or permission check.
- Keep a versioned block contract shared by editor and renderer: approved block names, attributes, nesting/contexts, save markup, style/token supports, assets and any stable data references. Reuse supported stock blocks where feasible, adapt only necessary interfaces and defer unsupported blocks. Never silently discard content or turn unsupported HTML into executable output.
- Each content item has a stable ID, type, lifecycle and revision pointers. Each revision holds its title/body, schema version and typed field/SEO/template selections. The default approved source registry contains only Page and Article; optional typed developer-defined registrations are explicit manifest entries, not shipped business-specific types. Define vetted schemas in source; use relational columns and explicit relationships where queryable, with validated JSONB for flexible fields. Draft changes are not published changes. A content type defines data and capabilities, not a mandatory physical template file.
- Developers deploy reviewed themes. The B1 normal default starter contains Page and Article content types with no fictional data; [developer registry contract](content-registry.md). It contains five templates (home, page, article, archive and 404) and reusable header/footer template parts; developers may add compatible layouts. A manifest identifies template/part IDs and bindings, and a documented subset of theme.json defines shared tokens and permitted editor styles. Authorized administrator overrides are immutable, separate from theme files, and preserved across updates. This bounded Phase 2B1 implementation supersedes the Phase 1 fixed page wrapper for explicitly themed releases; managed body media arrives in the first B2a increment, with full Image layout controls, shared-layout media, menu and query extensions remaining future work. [Theme contract](theme-contract.md) and [actual B1 package schema](press-phase2b-theme.md).
- Internal routes are normalized and unique within a site, with explicit ownership and reserved system/asset paths. Prefer stable content references resolved to current published routes; use validated single-hop 301 redirects when paths change; reject loops/collisions, not-found pages masquerading as 200, and unsafe external destinations. Technical SEO includes titles/descriptions, canonical origin configured by the site, noindex, sitemap and real status behavior. No SEO ranking guarantee.

Relevant upstream interfaces: [Gutenberg custom editor guide](https://developer.wordpress.org/block-editor/how-to-guides/platform/custom-block-editor/), [canonical block serialization](https://developer.wordpress.org/block-editor/explanations/architecture/data-flow/), [block metadata](https://developer.wordpress.org/block-editor/reference-guides/block-api/block-metadata/), [theme.json](https://developer.wordpress.org/block-editor/reference-guides/theme-json-reference/) and [block style engine](https://developer.wordpress.org/block-editor/explanations/architecture/styles/). These inform Kern's subset; they are not evidence that all WordPress interfaces work without its runtime.

## Publishing and recovery

1. Save an immutable revision through authorized, conflict-checked API operations. Preview uses the same renderer against an explicitly authorized draft/snapshot and private, non-cacheable delivery.
2. Capture the publisher's exact approved revision selections plus previously published revisions of unaffected items. Freeze routes/redirects, navigation, relevant schema and module versions, template/part/pattern/form revisions, resolved theme/version and asset digests. No implicit publication of another item's newest draft.
3. Build the complete small-site release in isolation; verify required routes and artifacts, safe output and dependencies. Only introduce partial/incremental rebuilds when full-build timing establishes the need.
4. Serialize activation per site and switch the public origin to a verified immutable release only if it matches the latest authorized request. Failures, interrupted preparation and stale requests must not overwrite the last successful release.
5. The active origin manifest is authoritative for public bytes; database published state is a reconciled projection. Request IDs are immutable/idempotent. Local filesystem rename and database commit are distinct systems; reconcile an interrupted response from the actual active release rather than guessing success. Rollback restores a prior coherent public release and revision map, not drafts, form submissions or live transactions.

Phase 2A demonstrates an actual multi-route release map consumed by a disposable manifest-aware static HTTP origin. A bare file server is not sufficient to establish correct 301/404 behavior. Production must verify the selected web server/CDN configuration, atomic origin activation, stale cache/asset compatibility and recovery in the deployment model. Distributed caches are not globally atomic.

## Native features and extension model

Forms are a core website feature, delivered through the approved future bundled optional first-party Kern Forms module; not a mandatory arbitrary plugin installation. Kern Mail is a separate optional first-party reusable mail configuration/service module, building on Laravel's core local transport and planned SMTP, explicit tests and protected credentials. See [confirmed product scope](product-scope.md) for transport, identity and pending implementation decisions. Use immutable form definitions and versioned public IDs, validated submissions, least-privilege storage, rate/spam controls, server-determined notification routing, and idempotency. A cached older form can submit only when its version is still approved under the active policy; distinguish persistence from successful notification delivery and never promise externally exactly-once email. Paid checkout, gated resources, membership, CRM integrations and larger search features are later modules, not MVP scope.

The approved future developer-owned source convention is `site/themes` and `site/plugins`; preserve existing source paths until a reviewed migration. Functional plugin blocks are independent of theme presentation, are trusted deployed code, and have explicit versioned contracts. [Confirmed product scope](product-scope.md) records the broader planned blocks, media, site discovery, extension and authentication choices, distinct from verified implementation.

Start as a **modular monolith** with small explicit internal contracts for content, routing, SEO, theme/blocks, media, publishing and forms. Future trusted modules may declare schemas, blocks, routes, policy scopes and jobs. Derive an extension interface from real modules before stabilizing it. A module manifest is not a sandbox: executable code and dependencies are reviewed and deployed by developers, not uploaded by ordinary editors. Untrusted services integrate through scoped APIs instead of arbitrary code execution in the CMS.

## Security, operability and acceptance

- Deny by default: server-side policies, session/CSRF controls, scoped roles, bounded input, strict block/media/link validation, no arbitrary script or executable upload. Separate public assets, authorized previews, private admin/data and limited dynamic routes; no private content in static artifacts or shared cache.
- Require a real threat model, dependency review/SBOM and update policy, independent security/accessibility review, CSP/security headers, process/filesystem/database isolation, and test data restoration before pilot. Use actual browser keyboard/responsive workflows and WCAG target review; compare performance with an equivalent properly cached website. Static architecture alone does not prove speed, accessibility or reduced maintenance.
- Treat release checksums as corruption detection relative to a trusted manifest, not signatures. Before production, bind manifest authenticity to independently durable approved receipt/signature and enforce publisher-only root permissions; test manipulated manifests, interruption and rollback. Establish on-disk/crash behavior, cache transitions and backup/restore recovery objectives.
- Preserve portability: a documented export of content, revisions, schemas, stable references, media, navigation, theme/pattern/override configuration and routes; private submissions, user identities and credentials require separate authorized procedures. Demonstrate clean-install import/restore independently of an optional management plane.

Kern's first-party source is licensed GPL-3.0-or-later; original upstream terms and notices remain intact. The maintainer's current source-only development snapshot is not a production or binary/package release. Review the actual conveyed dependency source, notices and compiled JS/CSS/WASM/worker artifacts before distributing build output; metadata alone does not establish compliance. These maintainer release gates do not restrict recipients' applicable license rights. See [NOTICE](../../NOTICE.md), [dependency review](dependency-license-review.md) and [source-release readiness](source-release-readiness.md).

For the rationale behind these choices, see [architecture decisions](decisions.md). Implementation evidence, contracts and test commands live alongside the source; update this document when a milestone is actually verified.
