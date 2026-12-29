# Kern Studio: selected product design direction

**Status:** Kern Studio is the selected design direction for Phase 2B–2D. The list-first workflow and full-site editing fidelity are required. Layout, implementation and validation remain planned, not shipped. The functional Phase 2A gate and production readiness remain separate. See [Studio implementation specification](studio-spec.md).

## Product promise

**Edit in context. Publish with confidence. Change the design without breaking the content.** Kern should feel like a purpose-built website workspace rather than a generic CMS dashboard or a smaller copy of wp-admin. Make frequent editing tasks direct and clear. Give developers a flexible, predictable theme system; contributors control content; publishers explicitly control what goes live. Never let a visual redesign weaken permissions, exact revision selection, markup validation or state recovery.

### Directions considered

| Direction | Main experience | Strength and cost |
|---|---|---|
| **A. Kern Studio — selected** | List-first content directories, whole-site theme-accurate editing canvas, contextual Details/Block inspector, real preview and exact release review. | Fast everyday edits and deliberate site building; fits the existing native editor and avoids a second canvas. |
| B. Site Explorer | Enter a site through its private, navigable rendered preview and jump from selected elements to their editable source. | Visual confidence for occasional editors; requires reliable source mappings and secure preview messaging, and is less efficient for large typed collections. |
| C. Content Desk | Enter through a focused, keyboard-friendly content directory, then open records and preview output. | Efficient for structured staff/news/service records, but weaker for visual layout work. |

Kern Studio is selected, with C-style list-first directories for all content types. Site Explorer and Content Desk remain considered alternatives; preview navigation may be explored later if secure, precise source mapping is supported. Do not call a mock click-to-edit overlay implemented. Aim for earned familiarity, not novelty at the expense of editing.

## Navigation and role boundaries

One shared application shell. Default to Content or the last eligible working area, not an ornamental dashboard. Keep the current site, current work context, saved/live state and primary action visible. Stable, role-filtered navigation should include only available features:

- **Content:** Pages and registered content types, e.g. Articles, Services, Staff (labels from the type descriptor).
- **Media:** search, select and manage assets when authorized.
- **Website:** Navigation, Templates, Template parts, Patterns for authorized site/layout editors. Page paths and menu order are distinct.
- **Forms:** form definitions and a submission inbox independently permissioned when implemented.
- **Publishing:** selected changes, active release and history for publishers; appropriate read-only status for other roles.
- **Settings:** authorized site administration, not executable-code editing.

Search title, route and allowed resource types; show results grouped by kind and state. A visible Search control is always available. Contextual `Cmd/Ctrl+K` outside the editor can open quick search/actions, but preserve Gutenberg link shortcuts and slash block insertion inside the canvas. Test actual keyboard conflicts and focus restoration before assigning shortcuts. No unauthorized names, counts or search results; server authorization is authoritative even where controls are hidden.

## The primary workflow

### 1. Find or create content

Selecting Pages or any other content type always opens its searchable, sortable, filterable, paginated directory first, even for 100+ items. Use a refined, accessible table with title, path, separate saved-draft and live state, modified time and type-appropriate configurable columns. Row actions Edit, Preview, Publish (opens exact revision review), and Archive (staged, reviewed operation) respect authoritative capabilities. Bulk actions use explicit selected item/revision identities, review and confirmation, with no implicit whole-site publication. Opening a row enters the focused editor; returning preserves search, filter, sort, page, scroll and focus when still valid. Include a type-aware `New` action. A hierarchy view is useful for pages but not a substitute for menus. New draft asks the minimum title/required typed fields, suggests a path and opens the editor; address advanced properties later. Empty states explain what the item does and the next eligible action. A directory is not where decorative metric cards belong.

### 2. Edit the document, not the chrome

The actual site-styled canvas must appear in the first viewport, not below a long metadata form. Editing should feel like editing the entire finished site: render the resolved site template, shared header and footer, real theme typography, spacing, breakpoints, imagery, blocks, and assets within the canvas itself. This is a required editing experience, not merely a separate Preview button or a facsimile built from admin CSS. Keep the native Gutenberg body editable within that context; shared header/footer, bound fields and surrounding template are protected in content mode, with authorized layout editing as a distinct mode. Keep a compact context header with title, path/type, `Save draft`, current state, real Preview and `Review changes` for publishers. Optional outline and inspector collapse independently. On a common laptop, use one panel at a time when needed rather than squeeze the actual document between permanent sidebars. Use the single native Gutenberg editor and genuine stock insertion, navigation, selection, undo/redo, link and clipboard affordances already supported by the editor.

```
Kern   Site / Content / Services / Design     Saved draft · not live    Review changes
Back to Services   Outline   Add block       Undo Redo     Preview     Save draft
┌ optional outline ┐ ┌────── site-styled document canvas ──────┐ ┌ Details / Block ┐
│ Page structure   │ │ Design                                 │ │ Relevant fields │
│ Intro            │ │ /services/design · Service              │ │ and settings    │
│ Features         │ │ Shared header (read-only context)        │ │ SEO / History   │
│ Contact          │ │ Actual editable Gutenberg content       │ │ as needed       │
└──────────────────┘ └────────────────────────────────────────┘ └─────────────────┘
```

Typed fields and block body have distinct responsibilities: the title may be rendered as a locked template-bound field, but an independently authored heading should not silently synchronize with it. Put route, typed metadata, template assignment and SEO into a contextual Details panel; expose required fields and actionable validation immediately. Show only selected block settings and approved tokens. The editing canvas and public renderer share the same approved theme style/asset and resolved layout context for the selected revisions; editing affordances may differ but site presentation must not. Keep theme CSS isolated from admin chrome and require explicit mode transitions for global editing. The separate preview must also be actual rendered output, clearly labelled Live / Saved draft / Selected release only when the corresponding perspective exists. If working changes are unsaved, communicate that the preview doesn't include them or first save an explicit draft. Viewport presets may initially target only preview until the native editor adapter supports real editing-canvas presets. Actual editing-canvas parity at matched desktop and mobile site viewport widths remains mandatory: verify the native canvas at real responsive browser sizes, never substitute a separate preview, and do not advertise unsupported interactive controls. Private preview authorization and cache isolation matter as much as visual fidelity.

Keep manual Save draft explicit now. Consider autosave only after immutable revision cadence, optimistic conflicts, recovery and privacy behavior are agreed. A captured save can finish while editing continues; accurately distinguish remaining unsaved changes from the acknowledged saved revision. Preserve unsupported/corrupt markup and offer explicit corrective revision, not silent normalization or loss.

### 3. Review and publish with confidence

This is the signature experience. A single-item review starts with just that confirmed saved revision; site-wide publication allows explicit selected revisions. Initial publication requires the required homepage/404 slots. Never choose all drafts implicitly.

1. **Included changes:** exact selectable saved revisions and operation (create/change/remove/override), with title, type and real revision metadata. Explicitly exclude unsaved or unrelated drafts.
2. **Public impact:** list actual dependent rendered routes, menus, canonical or redirects and shared layout/part effects when a verified dependency graph exists. Regenerated pages are not necessarily selected drafts. If impact is not known, say so. A required unpublished dependency needs explicit publisher selection or the release is blocked, never silent adoption.
3. **Checks and preview:** actionable blockers and accurate warnings, preview exact candidate selection with approved live fallback; compare live/candidate when supported. First-release incomplete preview context must be labelled honestly.
4. **Activate:** action names what will publish, e.g. `Publish 2 selected changes`. Confirm high-impact global changes. Freeze selected revisions; show pending, success, failure or unknown from authoritative request/active release evidence. Unknown status offers Check status, or resume of the same known request, not an unconditional retry with a new identity.
5. **History and restore:** show active release and selected-change summary; restoring known-good output requires an explicit review of that exact release. Preserve newer drafts and form submissions. A failed publication leaves prior live output unchanged. Origin activation does not imply a globally atomic CDN update.

Publish status must be understandable without reading revision IDs or colored badges. Contributors see actionable saved/read-only status rather than a confusing disabled publish control or an invented approval workflow.

## The rest of site building

- **Themes:** exactly five starter templates (`home.html`, `page.html`, `article.html`, `archive.html`, `404.html`), header/footer template parts and a defined `theme.json` subset. Developers can add/remove/edit templates in their own themes, with stable IDs and declared compatible types/default bindings. CSS/JS/PHP remain developer-owned source assets. Content types describe data; templates describe layout; parts describe shared composition. Use the same curated Gutenberg interface for markup, no second editor.
- **Templates and parts:** permitted layout editors may create immutable database overrides and preview against a representative item. List state Theme default / Draft override / Published override; ordinary editors see protected template fields/shared context, not editable global code. `Edit shared header` navigates to a separately permissioned part workflow and explains site-wide impact. `Reset to theme default` creates a draft; does not destroy history or publish immediately. Retain overrides on theme updates, surface incompatible bindings or missing referenced templates for explicit resolution. Freeze exact theme, asset, template/part and content versions in a coherent release.
- **Media:** real asset thumbnails/search, contextual alt/focal treatment and decorative status, upload/rendition/failure states, stable media IDs and approved asset versions. Verify usage counts/impact; no unknown data presented as measured. Image picker rather than raw URL as the default. No arbitrary active embeds.
- **Navigation and patterns:** stable internal IDs, validated external links, path rename impact; clear visual distinction between synced references and copy-on-insert patterns. Edits to a shared pattern require the proper permission; approved full publication updates dependent pages consistently.
- **Structured listings:** typed filter/sort and real published query data; directory entries can appear without manually editing every listing. The selected release defines the consistent detail/listing/route/sitemap context.
- **Forms:** a reusable versioned form definition, supported field types and reorder controls with accessible alternatives, explicit validation/confirmation and notification configuration. Synthetic test submission only. Separate authorized submission inbox/export and no submission data in public output. Embed approved form definition/version, not unrestricted code. Retain safe runtime behavior across cached approved versions.

## Proposed visual language

Quiet, warm neutral product chrome; a canvas whose complete site presentation comes from actual theme-derived styles. One legible sans for controls/data, fixed rem scale (12/16 label, 14/20 control/body, 16/24 fields, 18/26 section, 24/32 heading), 4px spacing rhythm, restrained depth, one consistent icon family and clear state vocabulary. Avoid ornament-only cards, gradient text, artificial metrics, gratuitous badges/motion, and dense admin menus. Keep the document visible; on narrow screens replace nav/inspector columns with accessible overlays, not a three-panel horizontal overflow. Motion should convey state (150–200ms; reduced-motion alternative).

Candidate admin tokens (proposed, not implemented):

| Role | Value | Use |
|---|---|---|
| paper, work surface, navigation | `#FFFFFF`, `#F6F7F5`, `#EFF2EE` | Canvas and subtle shell separation |
| ink / secondary | `#172720` / `#52635C` | Text and secondary labels |
| primary | `#145443` | One primary action and current selection |
| focus | `#005FCC` | Visible keyboard focus |
| success / warning / danger | `#216B4D` / `#8A4B08` / `#A12926` | Meaningful verified state plus text/icon |
| essential control boundary | `#74837B` | Legible control edges across neutrals |

Proposed solid colors calculate to ≥5.98:1 on white for main text/semantic/focus colors, primary white-on-green 8.83:1; essential control border 3.53:1 on the navigation neutral. These are calculated palette pairs, not measurements of actual controls or conformance. Test component states and theme rendering separately.

## Quality and acceptance

- **Directory scale:** seed 125 pages plus typed entries; verify first click into Pages always shows the paginated list, search/filter/sort across all authorized records, stable ties, no missing or duplicate rows across page navigation, configurable approved columns, exact selection review including across pages, and restored list state/focus after opening and returning from a row. Empty and no-match states differ.
- **Full-site editing parity:** compare editor and actual saved-draft candidate at the same theme/asset/template/part/content revisions and matched inner viewport widths 1440, 1280, 768 and 390 CSS px. Verify header/footer, typography, layout, spacing, block styling, image and responsive rendering; exclude only deliberate editor controls/outlines and dynamic nondeterminism with documented reason. Fail if a separate preview is accurate but editing canvas is not, or if theme styles leak into admin. Contributor cannot alter global parts by controls, keyboard, paste or API; authorized layout edit is a separate context and saved override becomes live only by explicit publication. See [Studio spec](studio-spec.md) for detailed test fixtures.
- Loading skeleton and truthful status. Empty/search no-match states teach the next permitted action. Validation links to offending fields/blocks and retains input. Conflict, expired session and unsupported markup preserve work as permitted with explicit recovery. Separate unsaved/saving/saved from live/pending/unknown/failed publication. Announce important status changes accessibly without chatter; no success label until exact active release verified.
- Target WCAG 2.2 AA for admin and rendered demo; keyboard skip and logical focus (including iframe/overlays); no traps, hidden focus, hover-only functionality, or drag-only ordering; labels, errors and state text; adequate target size (44px touch goal), zoom/reflow and reduced motion. Automated checks require manual keyboard and screen-reader review, representative breakpoints (desktop 1440, laptop 1280, tablet 768, mobile 390 and 320 CSS px reflow).
- Proposed workflow goals: first-time editor locates a known page, edits paragraph, saves draft and previews unassisted in ≤2 minutes; repeat editor median ≤60s. Add a typed entry through directory and preview. Publisher explains exact selected changes, impact and active revision before/after a successful or failed release, with zero unintended draft publication. These are test targets, not achieved results.
- Measure edit-ready time, p95 input responsiveness (target <100ms after ready on specified fixture hardware), save roundtrip (initial local target p95 <1s where infrastructure permits), preview/build latency, resource usage, development/editing and support effort. Compare against the same representative site and consistent cache/environment, not generic competing-product claims. Record verified limitations. A small formative test is diagnostic, not a statistically representative ranking.

Sequence: **2B** coherent workspace, theme/templates/parts, media, navigation/links, synced patterns/listings; **2C** native form creation and separated submissions workflow; **2D** real fictional-site editorial/developer/publisher workflow, accessibility, measured comparison and polish. Production hardening and an approved pilot are Phase 3. Frame owns implementation; Quill the single native editor; Press the renderer and frozen release; Mill data/APIs/permissions; Guard independent actual-flow verification; Canvas product direction and visual evaluation; integration lead reconciles decisions and checkpoints. Design changes do not override current gates or publication safety.

## References and evidence boundary

Observed Phase 2A functionality is not a final design: a content type tab bar, title/path/type fields and metadata precede the editor. In an actual 1100×800 synthetic editor screenshot, only the beginning of the main document canvas was visible at the bottom, supporting the selected direction for a compact context header and optional Details panel. This is a visual hierarchy observation, not a functional test failure, accessibility audit or usability result. The selected direction and target metrics are not implemented or user-tested. The three design explorations were visual concepts, not evidence of implemented features.

First-party reference patterns consulted December 29, 2026 (interaction ideas, not visual copying or comparative ranking): [Craft drafts/preview](https://craftcms.com/docs/5.x/system/drafts-revisions), [Webflow permission-scoped content editing](https://help.webflow.com/hc/en-us/articles/33961251014931-Edit-site-content-as-a-content-editor), [Sanity's actual frontend preview](https://www.sanity.io/docs/visual-editing/configuring-the-presentation-tool), [Sanity release grouping](https://www.sanity.io/docs/user-guides/content-releases) and [comparison](https://www.sanity.io/docs/user-guides/compare-document-versions), [Linear search](https://linear.app/docs/search) and [contextual command menu](https://linear.app/changelog/2019-10-07-contextual-command-menu), [WordPress block editor](https://wordpress.org/documentation/article/wordpress-block-editor/) and [site editor](https://wordpress.org/documentation/article/site-editor/), [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Kern's exact revision/activation semantics, developer-controlled theme, safe static rendering, and permissions remain its own.
