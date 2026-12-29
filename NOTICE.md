# Licensing and notices

SPDX-License-Identifier: GPL-3.0-or-later

Kern's first-party code and first-party documentation/test assets are licensed under the GNU General Public License, version 3 or (at your option) any later version. The complete GPLv3 license is in [LICENSE](LICENSE). The first-party license is a project-level declaration; it does not replace licenses or copyright notices on incorporated upstream components. The publisher has confirmed authority to convey the new first-party work under these terms; no first-party copyright-holder identity or assignment is inferred here.

## Original upstream components

- The Laravel application template is derived from [laravel/laravel v13.11.0](https://github.com/laravel/laravel/tree/v13.11.0), whose template metadata declares MIT. The original Laravel MIT copyright and permission notice is retained in [framework license](docs/architecture/laravel-framework-license.md), and its provenance is in [upstream notices](docs/architecture/upstream-notices.md). Original upstream rights and notices remain applicable to the copied portions and dependencies.
- The four unmodified Gutenberg PHP parser files in `third_party/gutenberg-v24.7.0/` retain their original GPL-2.0-or-later project license, bundled attribution/contribution notices and package metadata. Verify hashes in that directory's `SHA256SUMS`. Their original license and source provenance are retained; this declaration does not re-license standalone Gutenberg source or imply all of it is available under MPL alone.
- Composer and npm locks record exact dependencies, while `docs/architecture/` records declared license inventories and inspected third-party notices. Original licenses apply to each separate dependency. The original MIT, GPL, MPL, Apache, BSD and any other applicable notices must be preserved as required.
- The synthetic fixture PNG and canonical/negative fixture content are first-party test assets, not customer data or third-party artwork.

Maintainers intend the initial branch to be a source-code development snapshot, not a production or binary distribution. This describes the maintainer's release plan; it is not an additional restriction on any rights granted to recipients by GPL or the respective upstream licenses. The dependency/bundled-worker release readiness checklist is separate from the license itself.
