# Kern Studio: implementation specification

**Accepted product direction; implementation planned.** The priority is a website editor a client can understand and a developer can trust. This handoff refines [design direction](direction.md) and complements the [theme contract](../architecture/theme-contract.md). It does not claim that the new shell, paging, template editing, media, forms, or publishing review features have shipped. Phase 2A's bounded verified behavior remains the baseline; sequence changes through the integration lead.

## 1. Screen hierarchy and navigation

Use one persistent site shell, but optimize each screen for its actual job. Content and layout are separate permissioned workspaces, not separate editing engines.

| Surface | Main job | Layout |
|---|---|---|
| Content type directory | Find, scan, organize, create and select records | Site navigation left, full-width semantic table, compact heading and controls |
| Content editor | Edit one record in its full real site context | Compact toolbar above theme canvas, collapsible outline and relevant inspector |
| Website directory | Choose navigation/template/part/pattern | List of stable registered entries, origin/version/scope and status |
| Layout editor | Edit an allowed template or shared part | Same canvas and toolbar, explicit Layout mode and impact context |
| Review changes | Approve exact draft revisions, preview/check result | Dedicated review surface; included changes separate from affected output |

Selecting **Pages** or another type from navigation always opens that type's directory first. Never automatically open the homepage or first row merely because a type is selected. Content types derive plural/singular labels and field definitions from approved descriptors. For example, Pages, Articles, Services and Staff may each have different columns but share consistent behavior. Navigation items must be authorized and available; no fake or disabled future-service destinations in a production build.

Editor header: back to type, site and type context, status words, Preview, Save draft, Review changes. Use a visible active state; keyboard menu/search outside the editor may use Cmd/Ctrl+K only if it does not intercept Gutenberg commands. In the inspector, Details shows title/path/typed fields, compatible layout, SEO and other permitted properties; Block shows the selected block's allowed controls. No persistent duplicate title or editor. An optional outline displays genuine document structure, not an alternate editor.

## 2. List-first experience at scale

**Explicit synthetic reference fixture, not default registration:** 125 pages, nested paths, mixed live/draft states, 15 services, 12 staff records, 30 articles, varied dates, duplicate titles, and records denied to the test role. Include both published-with-new-draft and never-published records. These are synthetic acceptance fixtures, not real customer data.

Desktop conceptual layout:

```text
Kern / Demo site                           Search   Account
Content   Pages          [New page]
  Pages   Search title or path     Status ▾   Sort ▾    Columns ▾
  ...     [ ] Title ↑          Path             Live       Draft       Modified    ⋯
Website   [ ] Field testing    /field-testing   Published  Saved       Just now    ⋯
Media     [ ] About            /about           Published  In sync     Yesterday   ⋯
          Showing 1–25 of 125       Rows 25 ▾        Previous  1 2 3 4 5  Next
```

- Title and path are always available; state, updated date and row actions are defaults. Live and draft indicators distinguish actual active release membership from a saved candidate (e.g. Not live + Draft saved; Live + Unpublished changes; Live + In sync). Archived is a distinct lifecycle. Never infer live state from a successful draft save.
- Search permitted title/path over the complete authorized dataset, not just one loaded page. Default sort Updated descending, stable unique-ID tie-breaker; allow title, path, status and modified date where supported. If edits reorder a page while returning, restore the query and anchor to the record if still present; otherwise explain that results changed. Paged server/API queries require validated allowed fields, limits, scope and deterministic ordering. Use page size 25 default; 10/25/50/100 selectable if measured reasonable. Do not promise exact totals if they are not available; report returned range accurately.
- Filter by lifecycle/live/draft state, date and approved type-specific fields where meaningful. Display active filters and one Clear filters control. Column chooser uses permitted descriptor fields flagged as listable: e.g. article date/category, staff role, service category. Core identifying columns cannot all be hidden. Persist presentation preferences per user/site/type; do not send unauthorized field definitions or values. Do not indiscriminately index sensitive free-form fields or expose permissions through totals/search.
- Title is the primary accessible link; selection checkbox, row menu and other actions are separate controls. Row menu: **Edit**, **Preview** (latest saved revision or clearly stated live/default perspective), **Publish…** (opens review of exact saved revision; only publishers), **Archive…** (explains public removal or stages a non-live lifecycle operation). No destructive action by row-click; archive is not permanent deletion. If archive, rename, or deletion semantics are not supported, omit the corresponding action until implemented. A preview without a saved candidate may open the clearly labeled live rendering if available.
- Batch selection begins explicitly. The selection banner shows count and exact scope, e.g. “3 selected on 2 pages.” Header checkbox selects current page only; any future select-all-results must be a separate explicit operation and freeze actual snapshot identities. Carry exact selected record/revision IDs across page changes only with visible count and Clear selection. If filters change, either clear selection with announcement or confirm retained items before continuing; never conceal out-of-filter selections. Bulk publish/archive opens review and reports affected routes, selected/unselected revisions, blockers and permission changes. Mixed unsupported items must be explained, not silently skipped. Bulk archive is gated draft/operation and confirmation, never bypasses publication. Unknown publication retains and reconciles the same request.
- Keep directory state in validated navigation state/URL (query, filters, sort, page, size) and local user preferences for columns; restore scroll and focus on return/back navigation. Do not store record content or sensitive search data in durable shared client storage. Show accessible loading, no records, no matches, request failure with retry, expired/forbidden and partial/stale state; never replace failed request with a false empty directory.
- Table landmarks, proper row/column headers, sort buttons with aria-sort on the active column, explicit pagination controls, labeled selection and row menus, logical keyboard order. At narrow widths keep title/status/actions visible and disclose supplementary details per row or allow table-region scrolling; no page-wide horizontal overflow. Touch targets aim for 44px. Screen-reader and keyboard selection/review must behave equivalently.

## 3. Full-site editing fidelity, not a styled document facsimile

### Required editing experience

A contributor opening Field testing sees the **same website** they would recognize from the rendered saved draft: the actual theme header/nav, site typography, width constraints/layout, body slot with the actual editable Gutenberg blocks, media, surrounding template, and footer. Theme context must scroll naturally with the document. The canvas is not a separate generic white editor pretending to match. A Preview tab alone is not sufficient. The editor may expose selection outlines, caret, block controls, inspector and clear protected-area labels outside site presentation; those are intentional editor-only overlays. Avoid permanent banners inserted into the theme flow.

Use native Gutenberg for editing authorable content. Reuse resolved, trusted theme assets and supported canonical rendering and layout contracts; do not hand-write a second template representation that drifts. The [theme contract](../architecture/theme-contract.md) governs compatibility, stable template IDs, selection, versioning, default bindings and allowed overrides. Architecture must prove an honest integration path: constrained declarative template slots, trusted asset manifest, single native editable body slot, actual server-authorized context and immutable render snapshot identity. The exact isolation/render adapter is an implementation decision to validate in a narrow spike before broad shell conversion. Do not assume a theme supports WordPress PHP hooks or all theme.json behavior.

### Context and boundaries

| Mode | Editable | Protected |
|---|---|---|
| Content | Body blocks; authorized typed fields in Details; compatible permitted template selection | Header/footer, surrounding layout, other records, global nav/patterns; template-bound title rendered from the typed title rather than independently modified |
| Authorized template layout | Declared allowed template blocks/slots in a draft override; representative record context | The representative record, shared parts not explicitly in edit mode, theme files, unrelated templates |
| Authorized shared part | The selected part's permitted markup in a draft override with real surrounding site context where available | Other parts, selected content record and global settings not in scope |
| Preview | None; accurately labeled saved draft/live/selected release perspective | Everything |

When selecting protected header/footer in Content mode, do not show editing handles or allow mutation. An authorized user can choose a clear "Edit shared header" action that opens its **separate** permissioned context, provides the site-wide impact and preserves their original return location. A contributor without layout access sees a quiet protected indication only if needed for comprehension, not a forbidden menu. Server permission, scope and markup validation are mandatory even if controls are hidden. Prevent accidental navigation away from dirty body; don't save, discard or include unrelated drafts implicitly. Layout editing is not authorization to publish; shared changes require review before activation.

### Shared render identity and theme styles

For each editor context, resolve and communicate exact site ID, content record/revision (working vs saved), template ID and source/override revision, theme ID/version/digest, referenced part and pattern versions, media asset versions and permitted rendering data. Use authoritative server-selected live fallback and explicitly selected allowed draft references, not whichever draft is newest. Editors see the selected context and may consciously reload an updated one. If a template or part is missing/invalid, show actionable unavailable context, preserve and recover content; do not degrade silently to a generic editor and call it faithful.

- **Fonts/tokens:** exact supported theme.json-derived presets and loaded font assets; same font family, weight, line height, tracking, color and sizes as public. Admin typography is separate.
- **Layout:** actual declared template regions, widths, gap, padding, full/wide alignment capabilities, breakpoints, header/footer composition and mobile navigation styling. Do not reuse admin screen width as the responsive site width; where implemented, a labeled Desktop/Tablet/Mobile preset uses a known inner site viewport. Presets may initially apply to the separate preview only until the native adapter supports real canvas presets. Even without an editor viewport toggle, the actual editing canvas must match the site across responsive browser sizes; verify matched inner viewport widths in both contexts, never substitute preview evidence. On small devices use accessible collapsible panels and actual available viewport; never misleadingly label a scaled miniature pixel-exact if the breakpoint differs or advertise an unsupported control.
- **Assets:** same allowed approved theme CSS/fonts/images and media rendition/aspect/focal/crop logic. Resolve internal references from the same content snapshot. Only trusted theme code may run where appropriate; do not execute arbitrary editor input or attach untrusted theme styles to admin document. If runtime scripts/widgets cannot safely execute in editor, identify the behavior limitation (while preserving static visual fidelity) and use actual isolated preview for interaction tests.
- **Isolation:** use existing native editor's isolated surface where feasible; ensure style scope/security under supported embedding. Do not place a separately editable iframe on top of a rendered site. Protect non-body context from editor mutation, ensure no extra serializer writes shared parts into a page body, and do not inject unchecked HTML. Frame/Quill/Press jointly validate adapter and trust boundary before declaring success. Test same computed inner CSS viewport, font assets loaded, media loaded and reduced-motion mode across public/editor; no browser remote requests to private data from public code.
- **Working changes:** while typing, authorable blocks reflect working state immediately. The surrounding protected context remains a clear stable version. After explicit save, the saved-draft rendering should match the editor site surface for corresponding exact revisions. Preview must indicate whether unsaved work is excluded. Publication must not silently include an unsaved layout, unrelated newer draft or unpublished dependency. Theme update/override incompatibility requires explicit resolution and prior live release remains intact.

### Exact starter templates and extensibility

The starter theme defines `home.html`, `page.html`, `article.html`, `archive.html`, `404.html`, reusable editable header/footer parts and basic developer-owned CSS/JS plus the supported theme.json subset. Additional developer-registered layouts are supported via stable manifest identifiers and declared compatibility; they need not be added as product routes or hardcoded UI tabs. Type-appropriate compatible options should flow into editor Details. Layout list shows Theme default / Draft override / Published override, source/role scope, preview, allowed edit and reset as a new draft; never rewrite theme source, lose history or silently change live. Handle template retirements through validated references and explicit remapping.

## 4. Visual system and implementation handoff

The chosen direction is warm, legible, editorial and understated. Avoid universal metric cards, dashboard ornaments and dense sidebar menus. A directory is primarily a table; editor is primarily a site. These are initial product UI targets, subject to accessibility validation and responsive testing; **they never override site theme styles**.

| Token | Value |
|---|---|
| --kern-ui-paper / --kern-ui-surface / --kern-ui-nav | #FFFFFF / #F6F7F5 / #EFF2EE |
| --kern-ui-ink / --kern-ui-muted | #172720 / #52635C |
| --kern-ui-primary / --kern-ui-focus | #145443 / #005FCC |
| --kern-ui-success / --kern-ui-warning / --kern-ui-danger | #216B4D / #8A4B08 / #A12926 |
| --kern-ui-control-boundary | #74837B |
| Type | one legible sans/system fallback; 12/16 labels, 14/20 controls, 16/24 fields, 18/26 section, 24/32 heading (rem equivalents) |
| Space | 4px base; 8/12/16/24/32 rhythm; 8px restrained panel/control radius; no decorative shadows |
| Motion/focus | 150–200ms purposeful state transitions, reduced-motion alternative; visible 2px contrasting focus ring with offset and no clipping |

Initial desktop shell dimensions (CSS px, tune against actual screen): global nav about 216 wide while in directory; editor toolbar 56–64 high, optional compact outline 220–240, inspector 300–320. Prefer an editor focus mode/collapsible rail where space is scarce. At 1440, preserve large site canvas, collapse outline by default for content editing; at 1280 allow one panel, at 768 use overlay/drawer for nav/inspector/outline and full available site area; at 390 and 320 reflow with no chrome overflow, keep Save/Preview accessible, respect keyboard and focus restoration. Site viewport can be wider than available chrome only through explicit preview preset with labeled fit/scroll behavior, not by pretending breakpoint equivalence. No independent theme visual rules in the shell tokens.

Implement semantic shared primitives: SiteShell, typed Directory with Table/Filters/Pagination/RowActions, editor ContextHeader, StudioCanvas adapter, Outline, Inspector, state/status region, ReviewChanges. Names are proposals, not mandates to recreate existing functioning components. Extend the current ContentDirectory, AdminPage and native editor adapters where suitable; avoid duplicated save/publish state, metadata forms, server policy logic or competing editors. UI actions call existing or intentionally extended authoritative APIs. In collaboration with Mill validate server-side pagination/filter/sort and permission-safe totals before exposing scalable controls. With Press/Quill prove frozen context + real native editing parity before implementing broad template controls.

## 5. Independent acceptance and evidence

The following are required checks on actual testable builds, not claims about generated concept art. Guard records real build/commit, exact fixture IDs, environment, viewport, saved/active release identities, screenshots and measured outcomes privately; public docs include only sanitized summary. A mockup or stub is insufficient.

| ID | Test | Pass condition |
|---|---|---|
| S-01 | Enter Pages from any working area and from fresh login (if eligible default); fixture 125 pages + mixed types | Always type list, not first page editor; correct authorized records/count and 25 default page size; responsive controls work |
| S-02 | Search late-page title/path, combine filters, sort ties, change pages and page size | Results query full authorized set; deterministic sort; no duplicates/omissions for fixed fixture; no leaked records, fields or counts; empty vs no-match vs error distinguished |
| S-03 | Change permitted columns, open a particular row, edit/save, back and browser back | Column preferences scoped properly; original query/filter/sort/page/scroll/focus preserved or explained anchor when data moved; no silent discard of dirty state |
| S-04 | Row actions and bulk selection across two result pages including a newer unselected draft | Menu obeys role; explicit count + exact IDs; review freezes intended revisions; no implicit whole-site include; permission/stale/blocked revision handled; archive staged and confirmed; only selected revisions activate |
| S-05 | Contributor sees edit context with same saved revision and shared live/approved context as real candidate | Template, header/nav, footer, title-bound slot, body, spacing, typography, media and responsive presentation match; ordinary editor controls do not edit global context |
| S-06 | Repeat S-05 for desktop 1440, laptop 1280, tablet 768 and mobile 390 matched *inner site viewport*; use header navigation, headings, paragraph, wide/full align, image with aspect/focal behavior and real theme tokens as fixture | Same computed CSS values for comparable key nodes (font-family/size/weight/line-height/color, max-width/width/spacing), geometry relative to stable site container (target within 1 CSS px except documented per-engine rounding), same assets and resolved template/part IDs, visual screenshot comparison after font/media load. Mask only deliberate editor controls/caret/outlines or predeclared nondeterminism. Any material visual mismatch fails; no preview-only pass. |
| S-07 | Try mutate protected header/footer via UI, keyboard, paste, API and serializer | No unintended override/body/global changes; server rejects unauthorized writes; shared context remains intact. No CSS spill into admin or script trust bypass. |
| S-08 | Authorized layout editor opens header/compatible template, edits and saves override then previews/reviews/publishes explicitly | Clear distinct Layout mode + impact; content representative unchanged; protected context outside scope remains unedited; preview displays candidate only by explicit selection; all affected routes update consistently after activation; unrelated draft excluded; reset creates draft and leaves live/history intact. Contributor cannot open layout edit directly via URL/API. |
| S-09 | Unsupported context, invalid block, save conflict, expired session, rejected publish and dropped response | Preserve permitted working changes, actionable errors; preview label accurate; old live unchanged on failure; unknown is not success; same request reconciliation; no unreviewed fallback state. |
| S-10 | Keyboard and screen-reader review including iframe/canvas, tabs and overlays; 200% zoom/reflow at 320 CSS px; mobile keyboard; reduced motion | WCAG 2.2 AA target with actual automated plus manual review; labels, status announcements, focus/order/return, no hidden controls/traps, no drag-only action. At 390 ensure keyboard focus scrolls into view, primary actions remain reachable, no body-wide horizontal overflow. |
| S-11 | First-time editor finds page, edits a paragraph, saves and enters real preview; repeat editor same task | Target unassisted ≤2 minutes, repeat median ≤60 seconds; capture attempts/errors and actual elapsed times, not click-count proxy. At least one typed entry and safe publication exercised. |
| S-12 | Measure directory initial/query latency and input/scroll response with fixture 125 then larger optional fixture; measure editor ready/input/save/preview/publish with same environment | Record p50/p95 and resource usage, compare Phase 2A baseline where applicable; target p95 input responsiveness <100ms once ready, local save p95 <1s where infrastructure permits; report unmet targets honestly. |

Suggested stable evidence anchors (implementation should agree explicit semantics before relying on selectors): site shell navigation landmark, type directory main heading, semantic table and selected-count status, editor toolbar named Editor actions, isolated site surface with inner root and landmarks, header/body/footer regions, comparable canonical block IDs or fixture markers on both views, selected context metadata and accessible saved/live status. Test browser canvas document rather than any synthetic screenshot wrapper. Use stable IDs only for scoped test fixtures/context, not arbitrary public personal data.

### Delivery sequence

1. Frame and Mill make directories reliable, scalable and preserve existing save/publish behavior; verify against actual fixture. Frame creates the new shell and accessible states without changing theme contracts.
2. Quill, Press and Frame prove **one real theme layout in the native edit surface** including header/footer, typography, responsive widths, actual media and body slot; Guard checks both rendering contexts against the same exact snapshot. Resolve isolation/markup/versioning issues before applying broad template functionality.
3. Extend manifest-driven templates/parts, authorized layout mode, revision-owned overrides, real candidate previews and selected release review with coherent impact. Use the five starter layouts and developer-added compatible custom template; ensure no special-coded per-site layout.
4. Extend supporting media, patterns, structured listing and form workflows as their contracts become available; validate representative editorial/administrative tasks. Keep production hardening separate.

No implementation may trade away exact revisions, authorized scopes, dependency selection, render safety, validation or recovery for design polish. A thoroughly tested Studio beats a visually attractive but unreliable editor.
