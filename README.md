# Kern
Laravel Gutenberg CMS

## Phase 2A local development snapshot

Kern now has code-defined pages, services, staff and articles with immutable revisions, typed metadata, nested routes, SEO overrides, a directory/editor, coherent explicitly selected full-site publication and verified rollback. The fictional demo site has a homepage, services, staff, news, contact and true 404; forms and dynamic listings are not implemented yet. The editor supports a curated subset of 13 Gutenberg block types without WordPress. This is still an isolated local development prototype, not a production CMS or binary/package release.

See [Phase 2A tested evidence and limitations](docs/architecture/phase2a-evidence.md), [architecture and roadmap](docs/architecture/architecture.md), [workstream ownership](docs/workstreams/README.md), [typed content and publication contract](docs/architecture/mill-phase2a.md), [Gutenberg editor scope](docs/architecture/quill-phase2a.md), [release renderer](docs/architecture/press-phase2-publication.md) and [Phase 2A acceptance](tests/guard-phase2/ACCEPTANCE.md).

For a fresh disposable local gate with PostgreSQL utilities, PHP, OpenSSL, Python, Node and npm available, install the locked PHP and frontend dependencies, run `npm run build`, and install the separate browser test lock via `npm ci --prefix tests/browser-tools --ignore-scripts --no-audit --no-fund`. See [browser tooling](tests/browser-tools/README.md). Run `scripts/test-phase2a.sh native`, then `scripts/test-phase2a.sh http` and `scripts/test-phase2a.sh ui` independently; each script creates a fresh synthetic database, uses loopback-only admin and manifest static origins, and stops its own test processes. It intentionally retains private temporary logs and test data outside the source tree. Test source can be inspected without installing a browser. No production database or signed-in browser should ever be used.

The runtime admin entry is now `/admin` (content directory); the original single-page spike remains at `/admin/fixture` and in its historical Phase 1 API. A dedicated static file origin cannot emit redirect/404 policy from HTML alone; the prototype demonstrates the separate manifest-aware loopback origin, not a production routing adapter.

## Historical Phase 1 local prototype

This is an isolated four-block feasibility build, not a production CMS or a maintainer binary/package release. PHP 8.4, Laravel 13 and PostgreSQL 17 are the tested baseline. The supported editor document is intentionally limited to four versioned Gutenberg blocks (paragraph, heading, image and group); no WordPress runtime is needed. All dependencies and license obligations must be reviewed before distributing the prototype.

Copy `.env.example` to `.env` only in a private disposable installation, generate the application key, use unique PostgreSQL credentials and set different strong local fixture passwords. Never commit `.env`. Install pinned PHP and frontend dependencies (`composer install --no-scripts --no-plugins`, `php artisan package:discover`, `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build`), generate the local app key with `php artisan key:generate` after copying `.env.example`, then run `php artisan migrate` and `php artisan db:seed` in the intended disposable PostgreSQL database. The seeded contributor and publisher accounts are `editor@kern.test` and `publisher@kern.test`. Start the local admin server with `php artisan serve --host=127.0.0.1`; `/login` and `/admin` are the local entry points. The public origin serves only the active generated static release, never this application's directory. Set `KERN_RELEASE_ROOT` to a dedicated absolute private release-store location; its `current` symlink is the only public document root after the initial confirmed publication. Use separate origins for admin and static delivery. The spike is not a production deployment.

The PHP feature suite intentionally refuses a database other than PostgreSQL `kern_test`; migrate and seed that dedicated test database first, then `APP_ENV=testing php vendor/bin/phpunit --filter Kern`. Never aim the suite at a customer database. Session/CSRF checks require actual HTTP browser tests with `APP_ENV=local`, not just Laravel's testing middleware behavior.

See [tested Phase 1 evidence](docs/architecture/phase1-evidence.md), [dependency distribution review](docs/architecture/dependency-license-review.md), [Phase 1 API contract](contracts/phase1-api.md) and [upstream dependency source/notice information](docs/architecture/upstream-notices.md). See also the [source-release readiness checklist](docs/architecture/source-release-readiness.md).

## License

SPDX-License-Identifier: GPL-3.0-or-later

Kern first-party source is licensed under GNU GPL version 3 or (at your option) any later version; see [LICENSE](LICENSE) and [NOTICE](NOTICE.md) for its scope and original upstream notices. Third-party code keeps its original license terms, including the unmodified Gutenberg parser and Laravel MIT template. This is a source-code development snapshot; the maintainer has not released a production build, binary or package. Review the distribution checklist before such a maintainer release. This does not impose additional restrictions on recipients' rights under applicable licenses.
