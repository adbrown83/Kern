# Gallery acceptance (bounded Phase 2B2a increment)

Status: bounded Gallery integrated acceptance passed against the current editor and first-run foundation. This is not production clearance or the entire media roadmap.

## Verified current backend

The integrated source was exercised in fresh disposable PostgreSQL, actual Laravel and separate manifest-aware static origin using synthetic approved raster input. No demo content or accounts initialized by default.

| Gate | Observed result |
|---|---|
| Native PHP/PostgreSQL | 26 tests, 680 assertions, zero failures |
| Actual Gallery HTTP | 559 checks, zero failures |
| Pure Gallery renderer | 64 checks, zero failures |
| Prior actual first managed media HTTP regression | 353 checks, zero failures |
| Prior actual second Image controls HTTP regression | 378 checks, zero failures |
| Pure prior renderer regressions | 64 Phase 1, 84 expanded blocks, 70 site, 75 theme, 51 media, 67 second Image checks, zero failures |
| Actual full Gallery native browser | 36 checked interactions, zero failures |
| Actual compact Gallery private browser | 36 checked interactions, zero failures |
| Actual fresh private context HTTP regression | 74 checks, zero failures |
| Actual first managed Image browser regression | 51 checks, zero failures |
| Actual editor tools private browser regression | 39 checks, zero failures |
| Actual B1 theme and second Image browser regressions | 55 and 24 checks, zero failures |
| TypeScript, admin state, Vite | Typecheck and build successful; 23 state tests passed |

The final integration preserves the earlier private-preview correction, explicit neutral first-run initializer, native editor tools, compact toolbar and default body-only authoring with optional Show Site Context. Actual HTTP tests include the first private Gallery saved revision before Home/404 exist, with no public release or unrelated private data.

Actual HTTP tests verify ordered repeated image identity and independent per-child caption/alt/presentation, 12-child/8-column bounds, unsafe parent/child grammar rejection without mutation, selected unique raster closure, private media omission, authorized exact preview, explicit publication and stale/failure behavior. The historical stylesheet transition starts from a plain selected release with no Gallery CSS, publishes a Gallery with exact approved version/path/digest/bytes linked before the existing theme, selects a no-Gallery successor that omits its CSS and raster assets, and restores earlier Gallery and pre-Gallery releases byte-identically. The actual selected origin routes and assets retain identical response status, Location and byte digests with the owned Laravel PHP and PostgreSQL processes stopped in each public HTTP run.

## Reproduce

Install locked PHP/frontend and separate pinned local browser dependencies as described in the [developer guide](../development/README.md). Use the existing isolated runner with a fresh local database and distinct ports, never a customer database:

~~~sh
scripts/test-phase2a.sh native
scripts/test-phase2a.sh gallery
scripts/test-phase2a.sh ui-gallery
scripts/test-phase2a.sh ux-gallery
scripts/test-phase2a.sh media
scripts/test-phase2a.sh image-controls
scripts/test-phase2a.sh ui-media
scripts/test-phase2a.sh ui-image-controls
~~~

Pure renderer tests use the synthetic generation commands in [Press scope](press-phase2b-gallery.md). The integrated full Gallery browser used a real installation-local picker, native duplicate and move, append/upload with exact interleaved repeat IDs and per-use fields preserved, exact occurrence deletion, save/reopen, missing or tampered style fail-closed with verified retry, explicit selected release and prior rollback. All five matched inner viewports compared successfully; its complete active static origin remained exact after stopping PHP and PostgreSQL.

The separately exercised native Gallery editor test passed seven actual browser groups against synthetic API persistence; an independent static release/native Canvas comparison measured 1,680 exact style/geometry comparisons across five matched inner widths, after the genuine Show Site Context toggle. These corroborate the integrated tests, not replace them. Compact UX authors a private draft only, not a static release, so it cannot establish a public outage claim.

## Limits

See the [Gallery contract](gallery-contract.md) for exact curated native parent/child grammar and frozen core CSS policy. Actual editor/public comparisons use matched inner viewports and relative authored geometry, not absolute chrome/document positions; no general Gutenberg/WP equivalence, production security/operations, benchmark or formal accessibility certification is implied. Gallery is ordinary body-only. Cover, Media & Text, layout media, audio/video/files, approved embeds and other reusable CMS features remain separate increments. Source-only development checkpoint; no binaries or generated artifacts are being released.
