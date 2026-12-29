# Theme, template and override contract

**Status: bounded Phase 2B1 theme/layout implementation passed.** The exact implemented package, layout/field slot grammar, immutable revisions and release contract are in [Press B1 schema](press-phase2b-theme.md), [Mill B1 API](mill-phase2b1.md) and [B1 evidence](phase2b1-evidence.md). Phase 1 fixed wrapper and Phase 2A snapshots remain historical compatibility modes. This document preserves the broader accepted design direction; illustrative schemas and media/menu/query details below are not claims of full WordPress compatibility or completed Phase 2B2.

## Minimal starter, extensible developer themes

The starter is intentionally small:

~~~text
themes/<theme-id>/
  manifest.json
  theme.json
  theme.css
  templates/
    home.html
    page.html
    article.html
    archive.html
    404.html
  parts/
    header.html
    footer.html
  assets/          optional reviewed theme assets
  patterns/        optional reviewed reusable patterns
~~~

| Starter template role | Responsibility |
| --- | --- |
| home | Public homepage. |
| page | General content/detail layout; suitable for multiple compatible content types. |
| article | Article or other compatible detail layout, with approved content/metadata slots. |
| archive | Shared structured listing/archive layout; use only approved published data and query blocks. |
| 404 | System fallback with real HTTP 404, noindex and no sitemap inclusion. |

Theme source changes follow the [visible engineering checkpoint policy](architecture.md#visible-engineering-checkpoints): reviewed theme source on a workstream branch, reviewed integration on dev and releases only on main. Use synthetic fixture content; do not commit live overrides, site exports or generated runtime artifacts.

These five files are starter defaults, not a hardcoded platform limit. Developers may create, edit or remove additional templates in their version-controlled themes. Required system roles must always bind compatible valid templates; a theme may map roles to alternative files or shared layouts. The default mappings must be explicit and validated. A developer may retire an unused custom layout; a referenced layout cannot disappear without an explicit compatible remapping or migration.

The two reusable header and footer parts are Gutenberg-editable by users with designated administrative permissions. Editing a part creates a database override revision, not a write to the theme package. Shared parts update every page referencing them only through a successful authorized publication. General full-site editing, code upload, arbitrary PHP/JS/HTML injection or installable WordPress theme compatibility are not part of this contract.

## Manifest and shared style model

The theme manifest identifies a stable theme ID, version, supported Kern contract versions, relative source paths and asset digests/dependencies, registered templates/parts, default role bindings and content-type compatibility. IDs, not filenames or labels, are references. A rename of a file does not change its stable template/part identity; a deliberate change to an ID needs explicit mapping. Files resolve only inside the approved theme root; reject absolute/remote paths, traversal, unexpected symlinks and unsupported contracts.

A conceptual manifest shape (illustrative, see exact implemented B1 schema linked above):

~~~json
{
  "manifest_version": 1,
  "id": "kern-starter",
  "version": "0.1.0",
  "kern_contract_version": 1,
  "assets": { "theme_json": "theme.json", "stylesheet": "theme.css" },
  "templates": [
    { "id": "home", "file": "templates/home.html", "roles": ["home"], "compatible_types": ["page"] },
    { "id": "page", "file": "templates/page.html", "roles": ["detail"], "compatible_types": ["page", "service", "staff"], "admin_editable": true },
    { "id": "article", "file": "templates/article.html", "roles": ["detail"], "compatible_types": ["article"] },
    { "id": "archive", "file": "templates/archive.html", "roles": ["archive"] },
    { "id": "not-found", "file": "templates/404.html", "roles": ["not_found"] }
  ],
  "parts": [
    { "id": "header", "file": "parts/header.html", "admin_editable": true },
    { "id": "footer", "file": "parts/footer.html", "admin_editable": true }
  ],
  "role_defaults": { "home": "home", "detail": "page", "archive": "archive", "not_found": "not-found" },
  "content_type_defaults": { "page": "page", "service": "page", "staff": "page", "article": "article" }
}
~~~

The stable key is theme ID plus entry ID. A developer can declare additional compatible roles/layouts, asset dependencies, pattern references and whether a particular template supports an administrator override. A manifest is declarative, never permission to execute uploaded code.

Kern supports a **documented subset** of the familiar Gutenberg [theme.json settings/styles](https://developer.wordpress.org/block-editor/reference-guides/theme-json-reference/): approved colors, typography, spacing, layout and supported per-block styles/tokens. Version the subset and diagnose unsupported options rather than claiming full WordPress global-style-engine behavior. Generate or share a trusted stylesheet from these tokens; editor canvas, preview and public render use the same theme/token contract and corresponding CSS bytes. Public assets are content-hashed. Developer-only executable scripts or modules are separately reviewed and deployed; editors select approved controls, not arbitrary external URLs, CSS or JS.

The planned .html template and part format uses a versioned declarative structure and registered Gutenberg/Kern template-context blocks/slots: body content, approved typed fields, part references, and published query/listing context. Literal theme files are developer-owned trusted input, but any editor-generated override must use the block safety policy. Define exact placeholder/slot syntax, field/context capabilities and supported template block metadata in Phase 2B; do not assume a WordPress PHP callback, shortcode or arbitrary template expression is available.

## Content type is not template identity

A content type describes structured data, validation, capabilities and default route/selection behavior. A template describes presentation and the contexts it can render. Multiple content types can share a template; one type can use several developer-defined compatible templates (for example, general service detail and a specialized service layout). Keep type/schema ID distinct from template ID.

Resolution is explicit and deterministic:

1. Select required route role (home, archive, not_found or normal detail).
2. For a normal content item, use its revision-owned explicit template ID if allowed for its role/type/context; otherwise use the content-type default and then a compatible manifest role default. Do not infer a filename from the type name or substitute an incompatible layout.
3. Resolve the selected stable template/part IDs to the approved theme version. Apply an authorized published override revision when present; otherwise use the version's original file. For an authorized private preview, resolve only explicitly selected draft override revisions.
4. Verify dependencies, supported block contracts and slots. If a referenced ID is removed, a binding is incompatible, or a required part is missing, show an actionable error and keep the prior release live; require a developer-authored compatible mapping or deliberate reset. Do not silently switch an explicit binding to a different layout.

Server policies gate template choice, template/part edit, reset and publication. Developers manage source/theme versions and availability. Designated administrators may edit permitted templates/parts in Gutenberg, including header/footer, subject to the documented block/style/context restrictions; ordinary content editors edit page bodies and may pick only allowed layouts. Authorization to edit is not automatically authorization to publish.

## Immutable overrides and theme updates

Proposed logical override record: site/theme stable ID, entry kind (template or part), stable entry ID, immutable override revision ID, base theme version and source digest, contract version, canonical validated block content (or explicit reset/default reference), author/time and separate draft/published selection. The actual B1 schema and immutable default-reset version rule are documented in [Mill B1 API](mill-phase2b1.md).

- Save creates a new immutable revision with optimistic conflict checks. Never update theme files or overwrite a historical override. Use the same supported canonical validation and safe renderer for preview and publication.
- Reset is an **explicit** authorized operation selecting the current approved theme default for that stable entry (record the version/digest). It creates a new reset/default state; preserve old override history for review, export and rollback. A reset affects the public site only after a successful requested publication.
- Updating a developer theme **preserves** site overrides by stable ID. New defaults are used for entries with no override; changed default files cannot silently replace an existing override. Compare base versions/digests and contract/slot compatibility; surface changed defaults and incompatibilities for review. If a source ID is retired or an old override is incompatible, block the affected update/publication until the developer identifies a compatible target/migration or an authorized user deliberately resets. Preserve an orphan record/history for recovery; no destructive automatic merge or deletion.
- Keep old theme assets/versions and their resolved references for compatible retained public releases. A theme update and its published content/override snapshot activate together; never let a mutable on-disk theme update alter an already generated public page.

## Publication dependency boundary

Freeze exact selected content revisions and role/type/template bindings; theme manifest ID/version/digest, template and part source file digests or override revision IDs (including reset/default state), shared token/styles/assets, block/schema/module versions and compatible pattern, menu, route, form and published query dependencies. Resolve once for that authorized snapshot and build the entire site against it. Do not read "latest" drafts, mutable source files or updated asset bytes during a previously authorized build. Preview uses the same template resolution/rendering engine against its explicitly authorized snapshot; remains private and non-cacheable.

Activation must switch the coherent verified artifact/route/dependency manifest only after successful validation. A failed template update or unresolved part/binding leaves the prior release live. Rollback restores the prior coherent public template/part, content, route and asset snapshot; do not undo later drafts, source work, user records, form submissions or transactions. Export/restore retains stable IDs, resolved theme versions, overrides, explicit reset history and schema references; do not include secrets or private submissions in ordinary theme exports.

## Confirmed future theme and plugin boundary

The [approved product scope](product-scope.md) defines the next planned theme controls (default/wide/full, bounded spacing, semantic layouts, theme fonts/palette, named button styles), global logo variants, developer theme patterns and editor regular/synced patterns. Functional blocks from trusted developer plugins must not depend on a particular theme. The future `site/themes` and `site/plugins` directory convention is planned; current approved source/import paths remain unchanged until a separately reviewed migration. Exact controls, schemas, safe custom components and adapter contracts still need verification.

## Phase 2B acceptance targets

- The five starter roles render a fictional website. A developer adds an extra layout and uses it with more than one compatible type, and uses two compatible layouts for one type, without adding a platform-specific content-type template requirement.
- Reject missing/incorrect role bindings, unauthorized edits, unsupported code/styles, path escape and incompatible template removal; fail closed on unsafe overrides.
- An authorized administrator edits a header/footer part and an allowed template in Gutenberg, saves/reopens without invalid blocks, and previews safely. Draft edits never appear publicly; publishing changes all dependent routes through one coherent release. A contributor cannot edit privileged parts/templates or publish without authority.
- Upgrade a theme source version and prove compatible overrides remain intact; surface incompatible/removed entries instead of silently discarding them. Explicit reset selects the current theme default and preserves prior revision history.
- Verify shared token styling, preview/public renderer parity, accessible landmarks and keyboard/responsive behavior, exact template/part revision and asset hashes in release records, failure recovery and coherent rollback after an update.
- Verify authorized export/import and recoverability later with the site-level operational gates. These tests are target criteria, not completed implementation evidence.

See [architecture](architecture.md) and [decision register](decisions.md) for wider scope and gates.
