# Phase 2B1: frozen theme publication checkpoint

**Status:** renderer and source package WIP, native standalone tests pass. Database authorization, immutable revision persistence, actual Gutenberg editing and complete browser integration are separate acceptance gates. Not a production deployment or full WordPress theme compatibility.

## Versioned source package

The starter source is `themes/starter/`, with exactly five default templates and header/footer parts. Add another developer layout by registering its stable ID, allowed role/type combinations and path, and updating the source digest list. A source filename change does not alter the logical ID. Required role mappings and type defaults must remain compatible. A referenced removed ID blocks selection/release; it cannot silently remap.

The B1 manifest is a strict JSON object including an explicit developer-owned `content_types` descriptor list: `manifest_version:1`, `id`, numeric semver `version`, `kern_contract_version:1`, `assets:{theme_json:"theme.json",stylesheet:"theme.css"}`, `templates:[{id,file,roles,compatible_types,admin_editable}]`, `parts:[{id,file,region,admin_editable}]`, `role_defaults`, `content_type_defaults`, `sha256` (all declared exact file bytes). Home and 404 have fixed route roles; normal detail defaults use content type; an explicitly selected archive-capable layout may bind a page. `region` is `header`, `footer` or `fragment`; header/footer stable IDs match their regions. `assets/js/README.md` reserves developer-only script source; script serving and execution are disabled in B1 pending separate asset/CSP review.

`ThemePackage::load($approvedRoot)` reads only an already deployment-authorized local directory; reject path escape, symlinks, invalid shape and changed bytes. No upload or remote fetch. Exact return/frozen snapshot `theme` value: `{manifest,theme_json,files,digest,overrides}`. The `files` map is exact source text, including theme.json and stylesheet; `digest` is SHA-256 of deterministic JSON for sorted associative keys and unchanged list order/source bytes. This is a content integrity check, not a signature authenticating a privileged mutable source root. `ThemePackage::validate($theme)` rechecks without reading files. Deployment-owned CSS is trusted reviewed source, not editor input.

The curated theme.json v3 subset accepts fixed palette slugs text/background (six-digit hex), contentSize 20–80rem, system-ui/Arial/Georgia safe font-family choices, and four bounded spacing tokens, all used to generate scoped CSS custom properties appended to the trusted stylesheet. Unsupported settings/styles, ambiguous JSON keys, arbitrary CSS in tokens and remote asset URLs are rejected. The exact compiled bytes from `ThemePackage::stylesheet($theme)` must be supplied to preview/publication; stylesheet URL is derived from content hash. The same CSS bytes and layout context can be used inside the editor. Developer source changes require reviewed file checksums; no admin CSS or JS upload.

## Dynamic layout grammar

Pinned Gutenberg custom dynamic blocks save exactly these self-closing markers:

- `<!-- wp:kern/content /-->` — one direct body slot per template, none in parts.
- `<!-- wp:kern/title /-->` — optional page title, escaped as H1; reject duplicate body H1.
- `<!-- wp:kern/field {"key":"summary"} /-->` — typed field, valid only if available to every compatible type. The exact selected developer content-type registry defines its keys and types. An optional missing value emits nothing; a string is escaped and a date emits a validated time element. No arbitrary expression.
- `<!-- wp:kern/part {"id":"header"} /-->` — stable part reference, resolved within exact selected theme.
- `<!-- wp:kern/navigation /-->` — primary nav only in header, at most once; selected published paths/labels, not draft search.

Templates begin with header reference, end with footer reference; header/footer cannot be nested or repeated. Fragment parts can nest by direct part reference, with cycle, depth and expansion budgets. Dynamic slots are top-level only. Other blocks are rendered by the same existing strict stock renderer, and ordinary content cannot invoke layouts at all. No raw HTML, executable callbacks, arbitrary style or external links. Static wrapper generates a skip link, header, main and footer landmarks; starter does not inject a title where content can already supply it.

`ThemeRenderer::validateLayout($theme,$kind,$entryId,$body,$media)` validates declared editable entry and all dependencies using candidate body; route-level permissions and compare-and-swap revision are a caller responsibility. `validateTheme` validates the complete graph, including currently unused layouts. Limit 128 blocks per layout, 8 dependency depth, 128 part expansions, 512KiB expanded input, 1MiB source and 1MiB selected overrides. `editorContext` returns header_html/before_html/after_html/footer_html from the same renderer, exact CSS bytes/path/digest, version and theme IDs; the consumer must reconstruct allowlisted inert elements, not insert arbitrary markup as HTML. Private editor context and preview require caller authorization and no-store handling.

## Immutable publication

Snapshot schema v2 adds frozen `theme` and optional per-item `template_id` to the v1 site snapshot. v1 remains supported. `overrides` map uses keys `template:<id>` / `part:<id>` and exact immutable records `{revision_id,mode,base_theme_version,base_source_sha256,body,contract_version}`. A compatible override survives a source update by stable ID; reset mode requires exact current approved version/source digest/body. Old reset references require an explicit newly selected current default. Caller persists and selects only authorized immutable revisions. The pure publisher does not read "latest" file/database state.

The manifest adds `theme:{id,version,digest,stylesheet:{path,sha256},overrides,entries,item_templates}`, retaining each resolved template ID, revision ID (nullable source), source digest/body digest and override mode/base digest. Public bytes contain no raw source or override document; exact frozen input stays in the authorized request ledger. A failed build keeps the active release. Existing static rollback restores all previous artifact bytes and theme/layout metadata, without modifying editor history or draft state.

## Verification

From repository root with the pinned native PHP toolchain:

~~~sh
php tests/PressPhase2B/theme.php
php tests/PressPhase2/site.php
php tests/PressPhase2/blocks.php
php tests/PressSpike/run.php
~~~

Pure tests cover role/type selection, custom layouts shared between types, typed escaped fields, one shared immutable override, compatible version change, explicit reset, malformed/unsafe package/layout rejection, no body-slot invocation, preview/public byte parity, failed build survival and rollback. The existing loopback HTTP harness can serve the generated release with `python3 tests/PressPhase2/static-http.py RELEASE_ROOT --serve PORT`; it is a disposable origin test, not production Nginx/CDN validation. Structured listing query, reusable patterns, menus, and media expansion remain planned in B2. Native forms remain 2C. Operational hardening includes independent release manifest authenticity, backup/restore, updates and a limited approved pilot in Phase 3.

### Shared supported-block presentation

The starter stylesheet is an original implementation for the curated Gutenberg subset, not copied WordPress frontend styles. It supplies responsive flex columns, wrapping button groups, accessible focus styling, lists, quotes, separators, spacers and bounded responsive images. The editor canvas and public site both consume the same frozen compiled stylesheet; the admin shell does not act as a second styling engine. Columns stack at 781 CSS pixels and below; bounded explicit desktop basis values remain supported. The native public-browser fixture checks desktop and mobile layout, and the editor acceptance harness compares actual computed styles to same-snapshot PHP output. This is scoped fixture evidence, not a claim of full Gutenberg style compatibility.

### Generic content registry

Starter defaults are generic Page and Article only, with stable core schemas. Developer-approved theme source may register additional content types using `{type,label,plural_label,path_prefix,fields:[{name,type:"string"|"date",required,max_length?}]}`. A route prefix is a suggested editor default, not a requirement for all content paths; the common route policy still reserves system routes and prevents collisions. Limits are 32 types, 16 fields per type, string length 1–2000 characters, stable validated IDs, and explicit required/type/default template compatibility. Dates are validated calendar dates. Field values are never executable. Existing template IDs remain distinct from content type IDs; a developer can share one layout across several types or create additional compatible layouts. No fixture-specific service or staff types are built into the starter; fictional demo registration is explicit outside starter source.

New source imports require explicit registry declarations. Retained frozen pre-registry theme snapshots remain readable through a narrowly scoped historical descriptor adapter; original source files, hashes and stored historical releases are not rewritten. New full-site snapshot validation checks registered content type, field values and template bindings against the exact frozen registry. Remove an unused developer type/layout only in an approved new package after references are resolved; missing selected types, field schema incompatibilities, dangling defaults or template compatibility references block publication. Persisted draft/live reference migration is the backend's responsibility; retained release rollback is independent of current mutable source.
