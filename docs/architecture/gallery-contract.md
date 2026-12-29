# Bounded managed Gallery contract

Status: bounded integrated acceptance passed; see [measured evidence](phase2b2a-gallery-evidence.md). This defines the bounded increment, not a production release or a claim every stock Gallery variation works.

## Authoring and frozen selection

- Use pinned native Gutenberg Gallery with 1–12 direct ordered core/Image children, 1–8 columns, native crop toggle, managed full-size images with no link destination, and the native outside-caption grammar. Random/dynamic sources, arbitrary grid/style variants, remote URLs, links/lightbox, destructive image editing, and non-Image or nested Gallery children are not included.
- Every child occurrence is independent: two occurrences may reference the same immutable media identity with different contextual alt text (including missing descriptions, warned but permitted) or explicit decorative state, safe per-use aspect/fit/focal and caption (existing bounded child size markup remains valid, but Gallery columns determine authoring width). Stock child order, not asset-ID order, determines output. Adding assets cannot silently reorder or overwrite repeated occurrences.
- Reuse the existing installation-local media registry, byte/dimension/pixel intake limits, fresh approved picker reads, retirement-from-picker behavior, authentication, CSRF, quotas and PNG/JPEG/WebP renditions. No separate Gallery database. Resolve exact child media references; validate parent and child grammar; freeze only distinct approved originals and renditions of explicitly selected revisions. Unselected assets remain private.
- Gallery supports normal content bodies only. Uploaded layout media, Cover, Media & Text, files/audio/video and remote embeds are separate gates. No SVG or arbitrary markup.

## Versioned core block presentation

Approved theme packages, stylesheet hashes and historical artifacts remain immutable. Renderer-owned `resources/kern/gallery-v1.css` is a separate version-pinned trusted asset. The v3 selected snapshot has optional `block_styles`, absent unless selected effective content requires Gallery. When present, the exact `gallery` record contains `{version:1,sha256,path,bytes}`; path `/assets/kern-gallery-<sha256>.css` identifies approved source bytes and digest. Public release stores the exact stylesheet artifact and identity/path in its manifest. Gallery pages link it before approved developer theme CSS for normal theme overrides. Authorized preview serves exact hash-addressed bytes; native editing uses the same approved source even for a new unsaved Gallery. Unknown or mismatched identities fail closed. No author CSS or new dynamic fetching.

Historical snapshots without Gallery keep their exact previous theme and static output. A changed trusted block stylesheet requires a new version while retaining old source, not retagging. Active manifest and frozen snapshot must agree on exact style identity. Failed publication and rollback preserve previous artifacts. No broader CSS engine.

## Acceptance

Actual normal-core install, authenticated upload, native ordered Gallery, independent repeated occurrence metadata, exact save/reopen, stale and unsafe denial, explicit publication, CSS and asset closure, five matched editor/public viewports, rollback and static origin outage checks. Retain relevant prior media Image and theme regressions. Use only synthetic media and disposable local PostgreSQL/admin/static origins. Production hosting, unrestricted stock compatibility, binary distribution, formal accessibility certification and comparative benchmarks remain out of scope.
