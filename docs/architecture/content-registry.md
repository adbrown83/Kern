# Default starter and developer-registered content types

The normal Kern starter is not a services, staff-directory or fictional-company product. It starts with two content types, **Page** and **Article**, and these five template entries:

| Template ID | Role |
| --- | --- |
| home | home |
| page | detail |
| article | detail |
| archive | archive |
| not-found | not_found |

Header and footer are required shared parts, not additional templates or content types. The source starter does not seed business-specific records, navigation, fictional users or public fixture images. Services and Staff, their typed fields and routes, and the fictional company are included only in the explicitly opted-in local/testing acceptance demo. The exact test source is generated from the core starter into the disposable runner directory; it is not a second shipped default theme. The original fixed editor alias is demo-only. Historical migration and v1/v2 compatibility adapters preserve already-written prototype revisions and releases; they do not register those sample types on a fresh installation.

## Developer source contract

An approved immutable theme package contains a `content_types` array. The prototype intentionally supports one approved theme identity with versioned developer-controlled packages; switching arbitrary theme identities, runtime code uploads, graphical schema editors and arbitrary field types are later work.

Each descriptor contains `type` (safe stable lowercase identifier, up to 32 characters), singular `label`, `plural_label`, normalized `path_prefix` (editor suggestion, not a restriction on final site paths) and `fields`. Fields may be string with a bounded integer `max_length` (1–2000), or calendar date with no length parameter, and have `name`, `type`, `required` Boolean. Up to 32 types including the two mandatory core types and 16 fields each. Required string/date values must be nonempty exact valid values; omitted optional field values are absent, not fabricated empty strings. Unknown names, unsupported primitives, unsafe IDs/control values and invalid date/length are rejected. Reserved JavaScript property names are prohibited. Core Page has no additional fields; Article uses summary and publication date. The manifest declares every compatible type and default layout for an approved type; dedicated templates per optional type are neither required nor automatically created. Developer-defined templates may serve multiple compatible types using controlled field slots.

The developer adds/registers optional types, templates or parts by editing approved source and declaring their files, hashes, compatibility and defaults in a **new immutable version**. Register a reviewed source path under a local developer-controlled `kern.theme_sources` alias, then run `php artisan kern:theme:import <alias>`. Imported source is available for authorized review, not active editorial registration until the exact approved version is explicitly selected and its coherent site release activates. The first normal site publication must explicitly select an approved source version; the old no-theme publication path is only for explicit legacy/demo compatibility. A source version cannot be reused with changed bytes. No untrusted UI path, package or executable upload.

The stable registered type ID and field schema are immutable in PostgreSQL. Type schema changes require an explicit future revision/migration policy; changing safe display labels or path suggestions in a compatible source version is permitted. A candidate can remove an unreferenced optional template/type, but removal of a type with any retained content item, a template with current explicit or effective draft/live binding, or an entry with a current saved override is denied. The same check runs again at activation, so a pre-imported candidate cannot silently remove a newer binding. Old historical immutable releases/packages and data are retained, not rewritten. The five starter role defaults and required parts must remain valid; no dedicated Staff or Service template is required.

## Site initialization and editorial registry

Normal `php artisan migrate` then `php artisan db:seed` installs only approved core source and schema. It does not create users or site pages. Provisioning real users/production setup requires separate secure deployment work; the core acceptance runner deliberately creates its own synthetic authorized actors only after asserting default initialization has zero records. Developers configure site title, HTTPS origin, and optional stable route navigation in trusted installation config; the normal starter has no fictional navigation. The site has no public release until the publisher deliberately selects an actual homepage and 404 fallback with the approved theme.

The actual editorial directory returns schema-driven descriptors from active approved source, visible columns, type labels and path prefix. Generic fields are searched with parameterized literal matching. Template choice is revision-owned and compatibility-checked. User permissions and active source are checked on the server, and the browser has no hardcoded product-specific content type registry.

A coherent rollback restores the older frozen public package, content and redirects, not later private drafts. If a newer registered type owns retained items after rollback but is unavailable in the older active package, its original stored descriptor is explicitly marked inactive in authorized directory/read/history. Its data remains exact; editing, creation, publishing and archive of that unavailable type are blocked until compatible approved source is explicitly reactivated. No silent remapping or discard.

## Run explicit acceptance

Use `scripts/test-phase2b1.sh generic` and `ui-generic` for independent core-only initialization, versioned generic registration/selection and removal/rollback tests. The existing 2A/B1 synthetic integration runner invokes `KERN_DEMO_FIXTURES=true` and generates a temporary developer demo source with optional Service/Staff descriptors only in its own isolated database. Normal configuration default is false. Both runners require pinned local test dependencies and create their own disposable database, local admin/static origin and unique synthetic credentials. Never aim them at a real installation.

No claim of production readiness, arbitrary theme compatibility, business content semantics or finished CMS platform follows from this bounded source and test contract.
