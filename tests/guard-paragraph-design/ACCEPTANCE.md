# Paragraph-only bounded design controls: independent acceptance

Status: proposed acceptance gates, not implementation evidence. New ordinary
body Paragraph styles only; preserve the existing Heading, Gallery, Image,
layout and exact publication contracts. Use the pinned actual Gutenberg
serializer and native control evidence rather than infer parity from Heading.

## Native and canonical contract

- Establish actual two Paragraph siblings with distinct native block
  identities and exact canonical source, each independently selected through
  Studio's native editor. Exercise only confirmed theme palette tokens and
  physical side margin/padding presets; explicit None must match the actual
  native serialized value. Do not infer support for font size, font family,
  link color, gradient, typography, custom CSS or arbitrary colors.
- Verify native user edits, independent opposing styles, explicit Reset on
  one sibling preserving the second and authored inline content; both resets
  restore exact historical unstyled source. Save, fresh reopen, validation,
  and selected publication use exact immutable revision IDs and body bytes.
- Validate canonical native fixtures plus independent negative mutations:
  unknown color/spacing token, raw CSS/value/URL, event handler, unsupported
  property/class/attribute, malformed nested objects, duplicate keys,
  incorrect stock style order or value, empty maps and attempted use inside
  layout/template/shared part. Existing supported Heading and Gallery
  behavior must remain unchanged. Reject without mutating the draft or live.
- Verify authenticated Editor can save and preview; Publisher must explicitly
  select exact revisions to publish; Viewer/guest access, missing CSRF and
  stale credential-bound sessions remain denied. No implicit draft sweep or
  newly granted style/layout capability.

## Immutable release and actual responsive scope

- Start with a historical selected plain release (Home and fallback included),
  plus distinct existing styled Heading and Gallery pages. Unselected
  Paragraph style drafts must leave all public route and asset bytes intact.
- Check authorized private saved preview/context before first publication.
  After selection verify frozen stylesheet closure, exact version/hash/path
  and private/public identical approved bytes. Per-page stylesheet links
  reflect only each selected body; public pages with no new Paragraph style
  retain historical routes, CSS and asset bytes.
- Publish mixed Paragraph, Heading and Gallery; ensure selected style and
  image map closure matches only selected immutable bodies. Unselected private
  assets and pages stay absent. Remove Paragraph styles via Reset, preserve
  other active CSS. Remove the remaining styles separately and recover the
  original plain release. Roll back between mixed and plain releases with
  exact HTTP status, Location and every byte digest.
- Approve a synthetic versioned token-only theme upgrade; installation alone
  cannot mutate current release or theme tokens. Select exact upgrade
  explicitly and compare native actual content canvas, authenticated preview
  and public output at matched inner widths 1440/1280/768/390/320. Compare
  selected per-side computed spacing, text/background colors, inherited
  typography and relative authored geometry. Compact native keyboard controls
  and no whole-page overflow; do not mask geometry or synthesize editor UI.
- With selected release active, stop only owned PHP and PostgreSQL processes
  and compare every manifest route/asset response status, Location and byte
  digest. Retain previous Heading, Gallery, Image, Editor, Users and own
  account/security regressions, distinguishing scoped verified evidence
  from broader production, WCAG or multi-browser claims.

Expected independent runners after exact contract confirmed:
`tests/guard-paragraph-design/http-paragraph-design.py` and
`tests/guard-paragraph-design/ui-paragraph-design.cjs`.
