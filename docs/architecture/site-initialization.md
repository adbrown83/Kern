# Neutral starter pages: explicit first-run setup

Kern ships an approved starter theme and five default template roles. Normal `db:seed` imports the vetted starter package only; it never creates demo accounts or fictional content. After provisioning a genuine authorized publisher for a new installation, run the shared starter initializer to create only the two neutral private Page drafts needed for the first full public release:

- `/` — Home, with a native editable heading and blank paragraph using the approved Home template.
- `/404` — Page not found, with neutral recovery text and explicit noindex using the approved 404 template.

## Current source-prototype setup

Use the installation's own private PostgreSQL database and approved account setup. For a fresh local checkout, install pinned dependencies, configure `.env` and a unique application key, then migrate and import the starter theme. Do not overwrite an existing `.env` or regenerate an existing installation's key.

~~~sh
php artisan migrate
php artisan kern:theme:import starter
php artisan kern:site:init --admin-email=your-existing-publisher@example.test
~~~

When Laravel Sail is already configured in your own development checkout, the same commands run in that container:

~~~sh
./vendor/bin/sail artisan migrate
./vendor/bin/sail artisan kern:theme:import starter
./vendor/bin/sail artisan kern:site:init --admin-email=your-existing-publisher@example.test
~~~

Sail is not presently a pinned Kern runtime or installer dependency. The publisher account must already exist and have Kern's `publisher` role. This command does not create accounts, change roles, accept embedded passwords, or publish anything. Normal `php artisan db:seed` is also an approved way to import the starter package with demo mode disabled. Future first-run installer UI will invoke the same service after creating the authorized administrator; this is the interim explicit setup, not a full production installer.

## Safe repeated use and explicit release

The service takes the installation route lock and runs in one transaction. It retains any existing active `/` or `/404` Page and its exact revision, and creates only absent routes. If a protected path is archived, retained, inconsistent or claimed by a different item, it refuses before either page is written; resolve the old claim explicitly. A missing protected route in an installation with publication history requires explicit recovery rather than silently making a replacement. Repeating the command after success returns both preserved IDs/revisions and makes no new revisions, account or release. Existing sites may opt in explicitly; upgrades, migrations and normal seeding do not automatically mutate content.

These drafts appear in Studio. Edit them as needed. The first actual public release still requires explicitly selected exact Home and 404 revisions, plus the intended additional pages and approved theme version. Private preview and context work before a complete public release. No demo content, fictional business identities, implicit activation or restore operation is introduced.

## Verification

Reproduce with fresh disposable local runtimes (never an actual site) using `scripts/test-phase2a.sh starter-init` and `scripts/test-phase2a.sh starter-init-existing`. The normal case verifies no default demo accounts/pages, genuine existing publisher permission, exact authored immutable private drafts, approved binding, repeated no-op, and explicit complete publication. The existing case includes custom prior Home and unrelated private content, a synthetic protected-route conflict refused with no mutation, creation only of missing 404, and retained private body after release. Whole active static origin responses are compared after stopping owned Laravel and PostgreSQL processes. This is bounded setup evidence, not production hosting or a complete installer.
