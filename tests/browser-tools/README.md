# Local browser-only acceptance tooling (not application runtime)

The root app lock is left unchanged. Actual editor/HTTP acceptance requires a browser; **this separate test-only lock** pins `playwright-core` 1.66.1, `@sparticuz/chromium` 158.0.1 and `modern-tar` 0.8.7, matching the independently demonstrated Phase 1/2 editor test toolchain (Node 24.24.0; Linux x86-64 Chromium 158.0.8127.0 observed). The package's default executable may be platform-specific. No test browser, downloaded binary, dependency tree, screenshot or runtime output is part of the source tree or application distribution. Respect upstream licenses; do not redistribute this test binary as part of Kern releases.

On a disposable compatible machine, install exactly the test lock and run an inert preflight:

```sh
npm ci --prefix tests/browser-tools --ignore-scripts --no-audit --no-fund
node tests/browser-tools/preflight.cjs
```

For other platforms supply a compatible already-installed **local** Chromium executable with `GUARD_CHROMIUM_PATH`, while retaining the pinned Playwright Core dependency. A missing binary or incompatible platform is a reproducibility blocker, not a test pass. An explicitly configured `GUARD_ALLOW_LEGACY_BROWSER=1` can reuse an existing external Playwright package for troubleshooting (reported as non-pinned); do not confuse that with clean locked reproduction. Chromium installation/extraction is test-only, not an app install. Never use a signed-in real browser profile. Scripts create fresh contexts, use synthetic local credentials only, refuse external origins and do not contact the configured synthetic canonical host.

Run against a freshly seeded disposable Kern app and separate local static origin, within the same process/network namespace as the servers. See `tests/guard/ACCEPTANCE.md` and `tests/guard-phase2/ACCEPTANCE.md`. Tests that alter content/release require `GUARD_DISPOSABLE=1`, `GUARD_ADMIN_ORIGIN`, `GUARD_STATIC_ORIGIN`, fixture runtime passwords; Phase 2A browser gate is `node tests/guard-phase2/ui-phase2.cjs`. Do not target a customer or production application, and use a fresh seed per independent suite.

Pinned package metadata: Playwright Core Apache-2.0, Sparticuz Chromium npm wrapper MIT and modern-tar MIT. Package-level metadata does not describe all embedded Chromium binary components. Test dependencies and the browser itself remain separate local tooling; no binary conveyance is authorized by this setup. Future distribution of testing binaries would require its own original notices/source/provenance compliance review.
