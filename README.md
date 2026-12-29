# Kern
Laravel Gutenberg CMS

## Phase 1 local prototype

This is an isolated four-block feasibility build, not a production CMS or a maintainer binary/package release. PHP 8.4, Laravel 13 and PostgreSQL 17 are the tested baseline. The supported editor document is intentionally limited to four versioned Gutenberg blocks (paragraph, heading, image and group); no WordPress runtime is needed. All dependencies and license obligations must be reviewed before distributing the prototype.

Copy `.env.example` to `.env` only in a private disposable installation, generate the application key, use unique PostgreSQL credentials and set different strong local fixture passwords. Never commit `.env`. Install pinned PHP and frontend dependencies (`composer install --no-scripts --no-plugins`, `php artisan package:discover`, `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build`), generate the local app key with `php artisan key:generate` after copying `.env.example`, then run `php artisan migrate` and `php artisan db:seed` in the intended disposable PostgreSQL database. The seeded contributor and publisher accounts are `editor@kern.test` and `publisher@kern.test`. Start the local admin server with `php artisan serve --host=127.0.0.1`; `/login` and `/admin` are the local entry points. The public origin serves only the active generated static release, never this application's directory. Set `KERN_RELEASE_ROOT` to a dedicated absolute private release-store location; its `current` symlink is the only public document root after the initial confirmed publication. Use separate origins for admin and static delivery. The spike is not a production deployment.

The PHP feature suite intentionally refuses a database other than PostgreSQL `kern_test`; migrate and seed that dedicated test database first, then `APP_ENV=testing php vendor/bin/phpunit --filter Kern`. Never aim the suite at a customer database. Session/CSRF checks require actual HTTP browser tests with `APP_ENV=local`, not just Laravel's testing middleware behavior.

See [tested Phase 1 evidence](docs/architecture/phase1-evidence.md), [dependency distribution review](docs/architecture/dependency-license-review.md), [Phase 1 API contract](contracts/phase1-api.md) and [upstream dependency source/notice information](docs/architecture/upstream-notices.md). See also the [source-release readiness checklist](docs/architecture/source-release-readiness.md).

## License

SPDX-License-Identifier: GPL-3.0-or-later

Kern first-party source is licensed under GNU GPL version 3 or (at your option) any later version; see [LICENSE](LICENSE) and [NOTICE](NOTICE.md) for its scope and original upstream notices. Third-party code keeps its original license terms, including the unmodified Gutenberg parser and Laravel MIT template. This is a source-code development snapshot; the maintainer has not released a production build, binary or package. Review the distribution checklist before such a maintainer release. This does not impose additional restrictions on recipients' rights under applicable licenses.
