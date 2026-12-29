# Kern Gutenberg block audit and acceptance proposal

**Scope:** proposal, not a runtime change or fresh exhaustive acceptance run. Basis: corrected B1 public dev 644bdfa, tree caf6b8c5. Quill identified 116 exact core metadata IDs in pinned @wordpress/block-library 12.4.1, including three experimental plugin-only entries (113 other candidates); @wordpress/block-editor 20.3.1 and @wordpress/blocks 17.4.1. Fourteen stock IDs currently registered in Kern: 13 limited editable/renderable plus internal missing-block recovery. Thus 102 unregistered and 103 not writable. Five Kern-specific layout bindings separately counted. Inventory from exact installed metadata/runtime, not an approximate public catalog. Every block gets a documented disposition in the [human-readable audit](gutenberg-core-compatibility-audit.md) and [machine-readable pinned inventory](gutenberg-core-inventory.json). See the [Studio B2 design proposal](../design/studio-b2-spec.md) for interaction scope.

## Evidence and current limitations

B1 JS allowlist and PHP renderer contain the same 13 limited stock IDs: paragraph, heading, image, group, list/list-item, buttons/button, columns/column, quote, separator, spacer. Three children are not standalone inserter options: list-item, button, column. Actual stock canonical composite fixtures exercised all 13; positive native serialized and negative corpus tests, independent PHP rendering, real Studio edit/save/reopen and frozen publication, multiple theme versions, and native-editor/public responsive parity. The overall corrected B1 gate observed 116 browser checks, 2,572 HTTP checks, 38 generic-schema and 74 independent theme-native checks. These counts cover broad lifecycle and publishing, **not exhaustive per-block controls**. The older isolated stock harness had a floating Quote toolbar interception and was not claimed passed; the actual normal pointer/keyboard Quote-to-preceding-Column transition passed twice.

Critical distinctions:

- Image UI is still fixed to a synthetic PNG; ordinary core installation has no configured fixture media. It is demo-tested only; normal media selection/upload/renditions must be completed in B2.
- Paragraph, heading, list and quote rich text allow strong/emphasis/strike/code/sub/sup/br; inline anchors are not supported. Buttons accept bounded normalized same-site paths; publication requires valid selected public targets. No arbitrary URLs/styles/HTML.
- Group supports constrained div only; columns 1–6 equal/default or integer percent total 100, stacked mobile; quote paragraph children and optional citation; separator default appearance; spacer whole px 0–256. No generic style engine, arbitrary CSS attributes, anchor controls, block variation or WP feature completeness.
- JS local route check lacks PHP's 200-byte/eight-segment limits; image id/alt preflight broader than approved-media identity and PHP alt constraints; meaningful inline text's Unicode handling differs. Test paired boundary positive/negative inputs; matching allowlist IDs alone does not prove parity.
- Clipboard protection covers serialized comments in plain-text MIME. HTML clipboard, drag/drop, transforms, keyboard slash insertion, patterns, variations and imported old serialized content need explicit negative/roundtrip behavior. Unsupported stock controls can appear then invalidate a draft. Hide/disable unsupported controls where feasible; otherwise actionable guidance and original-byte preservation.

## Reviewed machine-readable block contract

Build on Quill's inventory rows (id, title, phase, status, upstream source, save mode, context, parent, allowed children, support keys, dependencies, recommendation, tests and metadata path). Add:

- Intent status: supported-limited, Kern-adapter, deferred, intentionally-disabled, internal-only. Separately evidence status: untested, unit, native-browser, integrated, verified-in-scope. Never conflate intent and evidence.
- Supported contexts, root/parent/child rules, approved attributes and controls/variations, example values, semantic output and asset dependencies; explicit unsupported controls/reason. Internal/missing-handler registrations never publicly render.
- Fixture IDs and immutable hashes: canonical native default plus representative accepted variants, denied controls/data, editor interactions, semantic/visual expectations. Record source/version/fixture digest and test receipt, not raw logs or private screenshots.
- Owning workstream, planned milestone, precise rationale. Every ID receives a disposition; no unclassified unknown or silently dropped block.

On every PR/build compare actual runtime registered/allowed/insertable IDs and PHP renderer-supported names against the manifest with context-specific dynamic binding grammar. Compare upstream metadata inventory, lockfile digests and attributes/variation/transform signatures with approved pinned revision. Any added/removed/changed ID or support semantics fail until reviewed inventory and fixtures update. Child-only/internal blocks intentionally differ from normal root inserter. Test actual running editor/renderer, not merely equality of arrays generated from the same manifest.

## Acceptance per claimed supported row

| Gate | Required actual evidence |
| --- | --- |
| Native editor | Insert via normal UI and required parent context, edit allowed controls/variants, keyboard focus, clipboard/undo/redo/delete/move/transform; no forced clicks; save actual native serialization and reopen fresh context at exact immutable revision, byte-canonical roundtrip. Include nested contexts and mobile editing where meaningful. |
| Controls and import | Unsupported settings/variations absent/disabled or explicit recoverable restriction. Try slash/keyboard/inserter, transform, plain+HTML paste, drag/drop/pattern and direct API injection. Unknown/malformed/deprecated source retains original bytes read-only or explicit corrective revision; never silently strips/discards. |
| Independent renderer | PHP receives exact real native browser bytes, validates and reconstructs safe semantic output with no WordPress runtime. Assert tag structure, rendered text/links/ARIA/children/assets, no editor comments or unexpected scripts/network. Boundary values and invalid nesting/attrs; parser success is not sufficient. |
| Security and authorization | Adversarial attribute/content/URL/encoding/disallowed HTML/style, malformed and oversized/deep nesting; unknown fields/blocks, unsafe scheme, traversal, event handlers, executable media, arbitrary CSS denied. No server fetch of user URLs. Role/CSRF/access on dynamic blocks and preview, no draft data/media leaks. |
| Accessible semantics | Heading/list meaning, alt/decorative choice, named links/buttons, focus/keyboard, captions, responsive layout, reduced motion when relevant. Human keyboard/screen-reader checks of dynamic controls and representative sites; no blanket WCAG claim. |
| Visual fidelity | Compare actual native iframe and public static output same immutable theme/layout/part/assets/content at matched 1440/1280/768/390/320 widths, styles/geometry and semantic/text/asset parity; intentional editor chrome excluded. Specific alignment/spacing/responsive variants tested. |
| Frozen adapter | Query/nav/pattern/media/forms have explicit stable Kern data and revisions, exact selected public data only, private changes can't leak in unrelated publish, links/IDs/renditions validated, cycles/dangling refs bounded. Failed/stale publish preserves previous bytes; rollback restores exact frozen relationship identities. Static public works after real admin/DB shutdown. No hidden WP execution dependency. |

Coverage invariant: every supported/adapter row must have actual positive and negative test registrations and evidence for claimed controls/context. Missing test = gap. Disabled/deferred row must be blocked in actual editor and backend with safe original-byte recovery. Internal blocks not standalone selectable/publishable. Unknown upstream ID fails closed. Report row-level counts/status rather than global passing assertion count as proxy.

## Incremental priorities

**B2 media and links:** make Image usable in ordinary core install. Approved local assets and trusted IDs, alt/decorative state and renditions, upload validation/permission; internal stable route resolution and explicit external-link scheme policy. Gallery/cover/media-text depend on this; audio/video/files/embed rows each separately reviewed. No remote embed fetch or executable content without a deliberately reviewed connector/sandbox.

**B2 editorial/layout convenience:** expand ordinary static blocks where practical site needs justify them (table, code, preformatted, pullquote, details, verse, etc. after inventory review). Prioritize essential inline links and safe design properties over obscure blocks. Group variants/styles explicit and bounded design tokens, semantic/security tests. Raw HTML/shortcode and WordPress-only runtime blocks disabled unless a separately reviewed compatibility plan exists.

**B2 structured data:** menus/navigation, query/listing adapters, synced pattern references, typed content context. WP post/query/comment/search/rss/calendar/login IDs each separately disposed; only Kern equivalents with explicit domain, permissions, frozen data, actual accessible output. Kern layout bindings are not evidence that WP core/post-* or Navigation, Query and template-part WordPress semantics work. Forms separate milestone; payment/commerce separately scoped.

**Before pilot:** all claimed supported controls/variants actual roundtrip, PHP semantics and negative gates; all unsupported IDs blocked. Pinned package upgrade/drift receipts, representative new-site build with menus/forms/media/query/patterns and content migration handling where scoped. Keyboard/responsive/human accessibility, multi-browser smoke, actual backup/restore/failure/rollback/outage, security/permissions, comparison with maintained equivalent site's performance and development effort. No production clearance or superiority claim based on isolated checks.

## Original decision questions (historical)

1. Approve exhaustive inventory and explicit status for every exact pinned core ID, not blanket implementation of WordPress-runtime features.
2. Approve supported controls/variants and priority: normal media, links, layout and structured listing first, then editorial conveniences; each deferred/disabled category gets a reason.
3. Define editorial role/context and whether unsupported options hidden or clearly read-only/recoverable.
4. Decide external-link, embed, media/download/file, raw HTML and shortcode policy. Recommend default deny executable/opaque blocks.
5. Continuous independent manifest gate in PRs and whenever pinned package changes, not a one-off checklist.

The [confirmed product scope](product-scope.md) records subsequent approved choices and remaining open implementation contracts; the first managed Image increment has separate [verified B2a evidence](phase2b2a-evidence.md). This original audit proposal is a historical source/acceptance record, not refreshed inventory status or proof of the newly approved scope. No exhaustive actual per-block test performed by this proposal.
