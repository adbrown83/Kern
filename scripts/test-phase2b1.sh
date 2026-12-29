#!/usr/bin/env bash
# Same isolated disposable PG/admin/static-origin lifecycle as the 2A runner.
set -euo pipefail
mode="${1:-theme}"
case "$mode" in native|directory|theme|ui-directory|ui-theme|ui-mixed-initial|generic|ui-generic|http) ;; *) echo 'Usage: scripts/test-phase2b1.sh native|directory|theme|ui-directory|ui-theme|ui-mixed-initial|generic|ui-generic|http'; exit 2;; esac
exec "$(dirname "$0")/test-phase2a.sh" "$mode"
