# Kern

**A website-first CMS. The editor you love, a foundation built for modern web development.**

Gutenberg changed how we build and edit websites. What if we had that familiar editing experience without needing the rest of WordPress?

Kern is an open-source CMS built on Laravel, PostgreSQL and Gutenberg. We're building it for developers, designers and agencies that want to create exceptional websites, give clients an approachable editing experience, and maintain control of their code and infrastructure.

## Why Kern?

- **Built for websites, not blogs.** Pages, structured content and developer-defined templates give teams the freedom to build sites around real organizations, without predefined business verticals.
- **A familiar, visual editing experience.** Kern Studio brings Gutenberg to a clean, content-first workspace. The editing canvas displays the site's actual theme and protected layout context, with editing controls defined by the developer.
- **Static-first by design.** Publish ordinary pages as HTML and assets, with narrowly scoped dynamic functionality when a site needs it. In verified local tests, published pages stayed available when the CMS and database stopped. Versioned releases support rollback without losing drafts.
- **Developer freedom without vendor lock-in.** Laravel, PostgreSQL, React and Gutenberg; open source, independent installations and developer-controlled themes. A planned separation of themes and functional plugins aims to keep content and functionality portable across compatible themes. No WordPress runtime is needed in the verified scope.
- **A more intentional CMS.** A smaller, reviewed set of block capabilities, explicit publication and permissions, and safety-conscious defaults, without requiring a pile of unrelated plugins.

## What we're building

- **A flexible design system:** theme.json styles, named variations, responsive layouts, reusable copy-on-insert and synced patterns.
- **Content and media that work together:** a managed media library, per-use image controls, menus, generic structured listings, taxonomy, site search and SEO controls.
- **Built-in options for essential website functionality:** bundled optional Kern Forms and Kern Mail, plus trusted developer extensions whose functional blocks are independent of theme presentation.
- **A self-hosted platform:** a guided first-run installer and equivalent CLI, reviewed native authentication with MFA and passkeys, and external identity adapters using the intended Laravel Fortify and Socialite foundations.

These are the product goals and roadmap. Features and controls are implemented and verified in bounded increments, with unsupported features explicitly deferred.

## Project status

**Active development — not production-ready.** As of December 29, 2026, the Dev prototype has a curated native editor; Page and Article content types with generic developer-defined types; five starter templates and shared header/footer; versioned layouts; exact selected full-site static publication and rollback; and ordinary-site managed JPEG, PNG and WebP images with per-use alt or decorative state. See the [verified managed media evidence](https://github.com/adbrown83/Kern/blob/dev/docs/architecture/phase2b2a-evidence.md) and [B1 theme and Studio evidence](https://github.com/adbrown83/Kern/blob/dev/docs/architecture/phase2b1-evidence.md) for test scope and limitations.

Other features outlined above remain on the roadmap or in progress. Kern has not been released as a production build, binary or package. Verified scope is not a claim of greater performance or security than other platforms.

### Explore Kern

- [Active development source (Dev branch)](https://github.com/adbrown83/Kern/tree/dev)
- [Developer guide, setup and historical test evidence](https://github.com/adbrown83/Kern/blob/dev/docs/development/README.md)
- [Architecture and roadmap](https://github.com/adbrown83/Kern/blob/dev/docs/architecture/architecture.md)
- [Confirmed product scope and planned features](https://github.com/adbrown83/Kern/blob/dev/docs/architecture/product-scope.md)
- [Kern Studio editing experience](https://github.com/adbrown83/Kern/blob/dev/docs/design/studio-spec.md)
- [Gutenberg compatibility audit](https://github.com/adbrown83/Kern/blob/dev/docs/architecture/gutenberg-core-compatibility-audit.md)

## Open source

Kern's first-party source is licensed under GPL-3.0-or-later. Third-party components retain their original license terms; see [LICENSE](https://github.com/adbrown83/Kern/blob/dev/LICENSE) and [NOTICE](https://github.com/adbrown83/Kern/blob/dev/NOTICE.md).
