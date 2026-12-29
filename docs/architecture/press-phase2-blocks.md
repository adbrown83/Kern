# Press: expanded curated block contract, Phase 2A

Keep the pinned Gutenberg canonical block format immutable. The official parser is a structure parser, not an HTML sanitizer; the same pure BlockRenderer validates editor saves and reconstructs safe preview/public HTML. No WordPress runtime or additional renderer dependency. Types are supported only for the tested subset of stock save output, not every WordPress inspector option or formatting variation.

| Block family | Phase 2A supported subset |
|---|---|
| paragraph, heading, image, group | Phase 1 preserved. Empty paragraph allowed. Headings level 1–6 integer; approved fixture PNG only; group default constrained; no arbitrary classes/styles/links. |
| list, list-item | Default unordered or ordered true standard decimal, meaningful inline item text and at most one nested list per item; only list-item children under list, and list-item only under list. No custom numbering/start/reversed. |
| buttons, button | Default buttons wrapper, button children only, button must have parent buttons. Meaningful label, exact approved class, normalized local route href. No custom attributes, target, action, external URI, query/fragment, encoded paths or arbitrary links in rich text. Safe future route can be saved in a draft; full site publication checks active route or declared single-hop redirect. |
| columns, column | One to six columns, nonempty child columns; all widths default/equal or explicit integer percentages 1–100 totaling 100, no mixed/fractional widths. Exact wrapper and generated bounded flex-basis property only; no arbitrary inline CSS or additional attributes. |
| quote | One or more paragraph children, optional citation rich text. No arbitrary quote attributes/variation, extra child types or cite event/style attributes. |
| separator | Only stock default hr class wp-block-separator has-alpha-channel-opacity; no styles/variations. |
| spacer | Integer 0–256px (stock default 100px). Canonical markup must exactly match bounded height attr and aria-hidden true; regenerate height property from bounded scalar, not arbitrary CSS. |

Rich-text inline tags remain strong, em, s, code, sub, sup and br with no user attributes; text is decoded then escaped. Enforce supported context/parent/child relations, bounded body (128 KiB)/blocks (128)/nesting (8), strict comments and JSON attributes. No arbitrary HTML, CSS, external URL, SVG, data URI, shortcodes, scripts, event handlers or server fetches. Unknown/invalid blocks or fields fail explicitly. These are narrow lexical shapes and trusted reconstructed output, not a general HTML sanitizer or arbitrary imports. A few harmless noncanonical inputs may still pass PHP safety checks but fail exact editor round-trip; retain explicit compatibility/recovery policy. Theme parity, keyboard/accessibility testing and eventual stricter canonical admission stay separate gates.

## Actual pinned-browser fixture evidence

Fixtures generated and validated by Quill's stock pinned Gutenberg packages in Chromium (same checked-in canonical bytes in Quill's shared contracts/fixtures owned paths):

| File | SHA-256 |
|---|---|
| kern-phase2a.html | 559ee7aef8efc282a2260359ecfd8a1527d99e4c8d98efefa647319675a94ac1 |
| kern-phase2a-columns.html | a2e7d6a4f48451432e89e81e5883af931aa0a5831af5a3e5b76a3790538a4a1e |
| kern-empty-paragraph.html | 2f59bce9d7bb9687def305689da57e9d2f65a70e06657df5b60b37075342482c |
| kern-phase2a-edited.html | 528ca3e0b28e4f9a0530849f4fc4006e19509dd7df162d932518d8f15ecbe95c |

Press tested the actual browser-edited fixture, including authored list text, new inserted list item, edited button/quote and clipboard text. All 13 concrete block types in the initial and edited fixture render safely and semantically; 50% style fixture and empty paragraph pass. Renderer output is deterministic, and page preview equals exact publication artifact for same selected snapshot and trusted theme.

### Local execution

From repository root after merging Quill's fixture paths:

    export KERN_PRESS_RUNTIME_ROOT=/path/to/private/disposable/scratch
    php tests/PressPhase2/blocks.php
    php tests/PressPhase2/site.php
    python3 tests/PressPhase2/static-http.py /path/from/PUBLIC_ROOT
    php tests/PressSpike/run.php

Until branches are integrated, point KERN_PHASE2_FIXTURE_ROOT to Quill's actual contracts/fixtures directory, and KERN_PHASE2_EDITED_FIXTURE to the authored edited fixture file if it is not yet committed there. The fixtures have one owner; this Press branch intentionally does not duplicate Quill's shared files.

Evidence: native PHP 8.4.29 **84/84 expanded checks**, including 57 rejected unsafe/unsupported mutations, actual edited render/full static activation, unresolved button target fails entire build with previous release intact, declared redirect target accepted. After changes, **70/70 site snapshot, 26/26 static HTTP, 64/64 Phase 1** passed. Reusable loopback-only static origin mode was also checked for 200 active and 503 without active release; no database or Laravel dependency in static HTTP delivery.

## Boundaries

No claims of all Gutenberg core functionality, arbitrary builder migration, complete accessibility/security certification, production Nginx/CDN deployment, cache durability or measured performance. Two narrow inline style values are generated from validated numeric attrs; production CSP/theme design must accommodate or map those to controlled classes. Developer theme controls style/layout and visuals; real editor/published styling parity requires independent browser verification. Forms, media uploads/derivatives, structured query/listing, custom blocks, plugin marketplace and dynamic endpoints out of this workstream. All work was local in isolated branch, no GitHub push or client data.
