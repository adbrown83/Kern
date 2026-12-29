# Heading-first bounded design controls: independent acceptance plan

Status: test plan, not implementation acceptance. Approved ordinary-body
Heading only. Native pinned Gutenberg serialization is the source contract;
fixture bytes and UI controls must be independently measured before tests
claim support. Do not extend layout or other blocks merely because stock
Gutenberg offers similar controls.

## Canonical and safety

- Real native selected H2 text/background palette controls use only the
  currently approved theme slugs text/background; physical top/right/bottom/
  left padding and margin use preset spacing 1 through 4. Explicit None/0
  is allowed only if actual native control/serializer proof agrees with
  renderer validation. No custom colors, gradient, typography, raw CSS,
  raw spacing values, selectors or style properties, arbitrary classes,
  or unsupported attributes.
- Exercise actual two same-text sibling H2s with distinct native client IDs:
  independently different colors and per-side spacing, editing and Reset
  on each, exact persisted new immutable revision, exact fresh reopen,
  no silent normalization of unsupported input, no draft-to-public sweep.
  Reset restores absence of that block's override rather than explicit
  theme defaults, retains the other sibling and all other body bytes.
- Use actual native positive and negative fixtures, plus deliberate unsafe
  mutations of canonical markup (mismatched attrs/classes/style, missing
  or extra property, unknown token, malformed/empty maps, arbitrary CSS/
  URL/event input, layout or non-Heading override). Rejection must preserve
  exact previous revision and release. Never test unsafe real assets.

## Real preview, publication and renderer

- Separate normal fresh PostgreSQL/PHP/Chromium and manifest-aware static
  loopback origins with synthetic accounts/content only; no simulated
  product API. Authorized preview may precede required Home/404, and must
  return the exact saved styled source, no-store and approved stylesheet.
  Denied viewer/anonymous preview, stylesheet access, missing/unapproved
  asset identities, no static release or ledger until explicit complete
  selection.
- Establish historical plain release without the new core stylesheet.
  Unselected styled draft changes none of its original static bytes.
  Publish exact selected heading; independently verify approved style
  version/hash/path, exact stylesheet bytes (authorized and public),
  stylesheet linked only on relevant page before approved theme,
  no public private route/asset leakage. Renderer classes/inline token
  variables exactly match verified native finite grammar.
- Publish a selected Gallery-only page and a mixed Gallery+Heading page.
  Manifest must contain exactly the approved style closure across selected
  bodies, per-page links must contain only the page's required immutable
  styles, and no-Gallery/no-styled-heading pages retain unchanged bytes.
  Newly unselected private styles cannot expand closure. Reset selected
  Heading styles, then separately remove Gallery, verify unused style
  records/artifacts disappear. Rollback to mixed and historical plain
  releases must recover exact old status, Location and digests.
- In actual native editing canvas use Show Site Context and matched inner
  viewports 1440/1280/768/390/320, not a replay or separate preview. Compare
  each exact Heading's computed text/background color, margin/padding
  top/right/bottom/left, inherited typography, width and relative authored
  geometry against real selected public HTML and authorized preview. No
  global overflow masking or arbitrary test CSS. Check meaningful keyboard
  selection/controls/reset in compact Inspector and no whole-page overflow.
- With actual selected static origin live, stop only owned PHP and PostgreSQL
  processes and compare every published response status/Location/byte digest.
  Prior Gallery, Image, theme, editor and Users regressions are independent
  retained gates; no production/security/WCAG claim from synthetic results.

Exact test names expected after native contract/runtime merge:
`tests/guard-heading-design/http-heading-design.py`,
`tests/guard-heading-design/ui-heading-design.cjs`.
