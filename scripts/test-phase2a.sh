#!/usr/bin/env bash
# Disposable local PostgreSQL, Laravel admin and separate manifest static origin.
# Never reads or mutates an existing database, production service or site.
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"
MODE="${1:-http}"
[[ "$MODE" == http || "$MODE" == ui || "$MODE" == native || "$MODE" == directory || "$MODE" == theme || "$MODE" == ui-directory || "$MODE" == ui-theme || "$MODE" == ui-mixed-initial || "$MODE" == generic || "$MODE" == ui-generic || "$MODE" == media || "$MODE" == ui-media || "$MODE" == image-controls || "$MODE" == ui-image-controls || "$MODE" == ux-image-controls || "$MODE" == media-limits || "$MODE" == media-limits-invalid || "$MODE" == media-limit-transition || "$MODE" == ui-media-limits || "$MODE" == fresh-context || "$MODE" == ui-fresh-context || "$MODE" == starter-init || "$MODE" == starter-init-existing || "$MODE" == ui-editor-tools || "$MODE" == ui-image-guidance || "$MODE" == ui-alt-warning || "$MODE" == gallery || "$MODE" == ui-gallery || "$MODE" == ux-gallery || "$MODE" == users || "$MODE" == users-validation || "$MODE" == ui-users || "$MODE" == heading-style || "$MODE" == ui-heading-style || "$MODE" == paragraph-style || "$MODE" == ui-paragraph-style || "$MODE" == profile || "$MODE" == profile-validation || "$MODE" == profile-nondb || "$MODE" == ui-profile ]] || { echo 'Usage: scripts/test-phase2a.sh native|http|ui|directory|theme|ui-directory|ui-theme|ui-mixed-initial|generic|ui-generic|media|ui-media|image-controls|ui-image-controls|ux-image-controls|media-limits|media-limits-invalid|media-limit-transition|ui-media-limits|fresh-context|ui-fresh-context|starter-init|starter-init-existing|ui-editor-tools|ui-image-guidance|ui-alt-warning|gallery|ui-gallery|ux-gallery|users|users-validation|ui-users|heading-style|ui-heading-style|paragraph-style|ui-paragraph-style|profile|profile-validation|profile-nondb|ui-profile'; exit 2; }
for cmd in php initdb postgres pg_isready createdb openssl curl python3 node; do command -v "$cmd" >/dev/null || { echo "Missing $cmd"; exit 2; }; done
[[ -f "$R/vendor/autoload.php" ]] || { echo 'Run composer install from lock first.'; exit 2; }
if [[ "$MODE" != native ]]; then [[ -f "$R/public/build/manifest.json" ]] || { echo 'Run npm ci and npm run build first.'; exit 2; }; fi
RUN=$(mktemp -d "${TMPDIR:-/tmp}/kern-phase2a-run-XXXXXXXX")
chmod 700 "$RUN"; umask 077
PGPORT="${KERN_TEST_DB_PORT:-55449}"
ADMINPORT="${KERN_TEST_ADMIN_PORT:-18049}"
STATICPORT="${KERN_TEST_STATIC_PORT:-18050}"
for port in "$PGPORT" "$ADMINPORT" "$STATICPORT"; do
  [[ "$port" =~ ^[0-9]+$ && "$port" -gt 1024 && "$port" -lt 65536 ]] || { echo 'Invalid local test port'; exit 2; }
done
[[ "$PGPORT" != "$ADMINPORT" && "$PGPORT" != "$STATICPORT" && "$ADMINPORT" != "$STATICPORT" ]] || { echo 'Distinct test ports required'; exit 2; }
# Fail closed if any service already listens on a proposed port.
python3 - "$PGPORT" "$ADMINPORT" "$STATICPORT" <<'PY'
import socket,sys
socks=[]
for p in sys.argv[1:]:
    s=socket.socket();s.bind(('127.0.0.1',int(p)));socks.append(s)
for s in socks:s.close()
PY
PIDS=()
cleanup() {
  for pid in "${PIDS[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  for pid in "${PIDS[@]}"; do wait "$pid" 2>/dev/null || true; done
  # Logs/data intentionally remain in the private unique temp directory only.
  echo "Disposable run results: $RUN"
}
trap cleanup EXIT
openssl rand -hex 24 > "$RUN/pg-password"
ARGS=()
[[ -z "${KERN_TEST_PG_SHARE:-}" ]] || ARGS=(-L "$KERN_TEST_PG_SHARE")
initdb -D "$RUN/pg" -U kern_owner --auth=scram-sha-256 --pwfile="$RUN/pg-password" --locale=C.UTF-8 "${ARGS[@]}" > "$RUN/initdb.log" 2>&1
postgres -D "$RUN/pg" -h 127.0.0.1 -p "$PGPORT" -c unix_socket_directories='' -c jit=off -c max_connections=20 > "$RUN/postgres.log" 2>&1 & PGPID=$!; PIDS+=("$PGPID")
for i in $(seq 1 100); do pg_isready -q -h 127.0.0.1 -p "$PGPORT" && break; sleep .1; done
kill -0 "$PGPID"
export PGPASSWORD="$(cat "$RUN/pg-password")"
createdb -h 127.0.0.1 -p "$PGPORT" -U kern_owner kern_test
export KERN_MEDIA_MAX_UPLOAD_BYTES=8388608 KERN_MEDIA_MAX_DIMENSION=4096 KERN_MEDIA_MAX_PIXELS=16777216
export APP_ENV=local APP_DEBUG=false APP_URL="http://127.0.0.1:$ADMINPORT" APP_KEY="base64:$(openssl rand -base64 32)" DB_CONNECTION=pgsql DB_HOST=127.0.0.1 DB_PORT="$PGPORT" DB_DATABASE=kern_test DB_USERNAME=kern_owner DB_PASSWORD="$PGPASSWORD" SESSION_DRIVER=database CACHE_STORE=array LOG_CHANNEL=stderr KERN_EDITOR_PASSWORD="$(openssl rand -hex 16)" KERN_PUBLISHER_PASSWORD="$(openssl rand -hex 16)" KERN_VIEWER_PASSWORD="$(openssl rand -hex 16)" KERN_LAYOUT_ADMIN_PASSWORD="$(openssl rand -hex 16)" KERN_RELEASE_ROOT="$RUN/releases"
cd "$R"
php artisan migrate --force --no-interaction
if [[ "$MODE" == generic || "$MODE" == ui-generic || "$MODE" == media || "$MODE" == ui-media || "$MODE" == image-controls || "$MODE" == ui-image-controls || "$MODE" == ux-image-controls || "$MODE" == media-limits || "$MODE" == media-limits-invalid || "$MODE" == media-limit-transition || "$MODE" == ui-media-limits || "$MODE" == fresh-context || "$MODE" == ui-fresh-context || "$MODE" == starter-init || "$MODE" == starter-init-existing || "$MODE" == ui-editor-tools || "$MODE" == ui-image-guidance || "$MODE" == ui-alt-warning || "$MODE" == gallery || "$MODE" == ui-gallery || "$MODE" == ux-gallery || "$MODE" == users || "$MODE" == users-validation || "$MODE" == ui-users || "$MODE" == heading-style || "$MODE" == ui-heading-style || "$MODE" == paragraph-style || "$MODE" == ui-paragraph-style || "$MODE" == profile || "$MODE" == profile-validation || "$MODE" == profile-nondb || "$MODE" == ui-profile ]]; then
    export KERN_DEMO_FIXTURES=false GUARD_DISPOSABLE=1 KERN_SITE_TITLE="Guard Generic Site" KERN_SITE_ORIGIN="https://guard-generic.example.test"
    if [[ "$MODE" == starter-init || "$MODE" == starter-init-existing ]]; then
        # First verify real publisher without an approved theme fails closed.
        php tests/fixtures/bootstrap-synthetic-actors.php
        if php artisan kern:site:init --admin-email=publisher@kern.test > "$RUN/no-theme-init.log" 2>&1; then
            echo 'FAIL starter init accepted without approved theme'; exit 1
        fi
        php tests/guard-starter-init/inspect.php > "$RUN/no-theme-state.json"
        python3 - "$RUN/no-theme-state.json" <<'PYTEST'
import json,sys
s=json.load(open(sys.argv[1]))
assert s=={'users':4,'items':[],'routes':[],'revisions':0,'requests':0}
print('PASS actual authorized publisher without approved theme is refused with no DB mutation.')
PYTEST
        php artisan db:seed --force --no-interaction
    else
        php artisan db:seed --force --no-interaction
        php tests/fixtures/bootstrap-synthetic-actors.php
    fi
    if [[ "$MODE" == generic || "$MODE" == ui-generic ]]; then
    python3 tests/guard-generic/generate-themes.py themes/starter "$RUN/generic-themes"
    export KERN_TEST_THEME_GENERIC_ADD_ROOT="$RUN/generic-themes/generic-add" \
      KERN_TEST_THEME_GENERIC_REMOVE_UNUSED_ROOT="$RUN/generic-themes/generic-remove-unused" \
      KERN_TEST_THEME_GENERIC_REMOVE_BOUND_ROOT="$RUN/generic-themes/generic-remove-bound" \
      KERN_TEST_THEME_GENERIC_REMOVE_OVERRIDE_ROOT="$RUN/generic-themes/generic-remove-override" \
      KERN_TEST_THEME_GENERIC_REMOVE_TYPE_ROOT="$RUN/generic-themes/generic-remove-type" \
      KERN_TEST_THEME_GENERIC_REMOVE_EFFECTIVE_ROOT="$RUN/generic-themes/generic-remove-effective" \
      KERN_TEST_THEME_GENERIC_REMOVE_RACE_ROOT="$RUN/generic-themes/generic-remove-race"
    php tests/guard-generic/native-registry.php . "$RUN/generic-themes"
    else
      export CACHE_STORE=database
      python3 tests/guard-media/generate-fixtures.py "$RUN/media-fixtures"
      export GUARD_MEDIA_FIXTURE_ROOT="$RUN/media-fixtures"
      if [[ "$MODE" == heading-style || "$MODE" == ui-heading-style || "$MODE" == paragraph-style || "$MODE" == ui-paragraph-style ]]; then
        python3 tests/fixtures/themes/generate-heading-token-upgrade.py themes/starter "$RUN/heading-token-upgrade"
        export KERN_TEST_THEME_GENERIC_ADD_ROOT="$RUN/heading-token-upgrade"
      fi
      if [[ "$MODE" == media-limits || "$MODE" == ui-media-limits ]]; then
        export KERN_MEDIA_MAX_UPLOAD_BYTES=100000 KERN_MEDIA_MAX_DIMENSION=800 KERN_MEDIA_MAX_PIXELS=300000
      elif [[ "$MODE" == media-limits-invalid ]]; then
        export GUARD_MEDIA_INVALID_LIMITS=1 KERN_MEDIA_MAX_UPLOAD_BYTES=invalid KERN_MEDIA_MAX_DIMENSION=800 KERN_MEDIA_MAX_PIXELS=300000
      fi
    fi
else
    export KERN_DEMO_FIXTURES=true KERN_TEST_THEME_DEMO_ROOT="$RUN/theme-demo" KERN_TEST_THEME_UPGRADE_ROOT="$RUN/theme-upgrade"
    python3 tests/fixtures/themes/generate-demo.py themes/starter "$KERN_TEST_THEME_DEMO_ROOT"
    python3 tests/fixtures/themes/generate-upgrade.py "$KERN_TEST_THEME_DEMO_ROOT" "$KERN_TEST_THEME_UPGRADE_ROOT"
    php artisan db:seed --force --no-interaction
    php artisan kern:theme:import upgrade
    APP_ENV=testing php vendor/bin/phpunit --filter Kern --no-progress
fi
[[ "$MODE" != native ]] || exit 0
if [[ "$MODE" == profile-nondb ]]; then export SESSION_DRIVER=file; fi
(cd "$R/public"; exec php -d upload_max_filesize=9M -d post_max_size=10M -S "127.0.0.1:$ADMINPORT" "$R/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php") > "$RUN/admin.log" 2>&1 & APID=$!; PIDS+=("$APID")
python3 tests/PressPhase2/static-http.py "$KERN_RELEASE_ROOT" --serve "$STATICPORT" > "$RUN/static.log" 2>&1 & SPID=$!; PIDS+=("$SPID")
for i in $(seq 1 100); do curl --noproxy '*' -fsS "http://127.0.0.1:$ADMINPORT/up" >/dev/null 2>&1 && break; sleep .1; done
kill -0 "$APID"; kill -0 "$SPID"
curl --noproxy '*' -fsS "http://127.0.0.1:$ADMINPORT/up" >/dev/null
export GUARD_DISPOSABLE=1 GUARD_ADMIN_ORIGIN="http://127.0.0.1:$ADMINPORT" GUARD_STATIC_ORIGIN="http://127.0.0.1:$STATICPORT" GUARD_EDITOR_PASSWORD="$KERN_EDITOR_PASSWORD" GUARD_PUBLISHER_PASSWORD="$KERN_PUBLISHER_PASSWORD" GUARD_DENIED_PASSWORD="$KERN_VIEWER_PASSWORD" GUARD_LAYOUT_ADMIN_PASSWORD="$KERN_LAYOUT_ADMIN_PASSWORD" GUARD_ENABLE_PREVIEW=1 GUARD_ENABLE_ROLLBACK=1
# Only transition mode restarts the owned PHP process with another reviewed
# local policy while preserving exact disposable PostgreSQL/static origin.
restart_admin() {
    local phase="$1"
    kill -TERM "$APID"; wait "$APID" 2>/dev/null || true
    PIDS=("$PGPID" "$SPID")
    if curl --noproxy '*' -fsS --max-time 2 "$GUARD_ADMIN_ORIGIN/up" >/dev/null 2>&1; then echo 'FAIL old admin still answering'; exit 1; fi
    (cd "$R/public"; exec php -d upload_max_filesize=9M -d post_max_size=10M -S "127.0.0.1:$ADMINPORT" "$R/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php") > "$RUN/admin-$phase.log" 2>&1 & APID=$!; PIDS+=("$APID")
    for i in $(seq 1 100); do curl --noproxy '*' -fsS "$GUARD_ADMIN_ORIGIN/up" >/dev/null 2>&1 && break; sleep .1; done
    kill -0 "$APID"; curl --noproxy '*' -fsS "$GUARD_ADMIN_ORIGIN/up" >/dev/null
}
case "$MODE" in
    http) python3 tests/guard-phase2/http-phase2.py | tee "$RUN/guard.log" ;;
    ui) node tests/guard-phase2/ui-phase2.cjs | tee "$RUN/guard.log" ;;
    directory) python3 tests/guard-phase2b/http-directory.py | tee "$RUN/guard.log" ;;
    theme) python3 tests/guard-phase2b/http-theme.py | tee "$RUN/guard.log" ;;
    ui-directory) node tests/guard-phase2b/ui-directory.cjs | tee "$RUN/guard.log" ;;
    ui-theme) node tests/guard-phase2b/ui-theme.cjs | tee "$RUN/guard.log" ;;
    ui-mixed-initial) node tests/guard-phase2b/ui-mixed-initial.cjs | tee "$RUN/guard.log" ;;
    generic) python3 tests/guard-generic/http-generic.py | tee "$RUN/guard.log" ;;
    ui-generic) node tests/guard-generic/ui-generic.cjs | tee "$RUN/guard.log" ;;
    media) python3 tests/guard-media/http-media.py | tee "$RUN/guard.log" ;;
    ui-media) node tests/guard-media/ui-media.cjs | tee "$RUN/guard.log" ;;
    image-controls) python3 tests/guard-image-controls/http-image-controls.py | tee "$RUN/guard.log" ;;
    ui-image-controls) node tests/guard-image-controls/ui-image-controls.cjs | tee "$RUN/guard.log" ;;
    ux-image-controls) node tests/frame/image-controls-ux.cjs | tee "$RUN/guard.log" ;;
    media-limits|media-limits-invalid) python3 tests/guard-image-controls/http-media-limits.py | tee "$RUN/guard.log" ;;
    ui-media-limits) node tests/guard-image-controls/ui-media-limits.cjs | tee "$RUN/guard.log" ;;
    fresh-context) python3 tests/guard-fresh-context/http-fresh-context.py | tee "$RUN/guard.log" ;;
    ui-fresh-context) node tests/frame/fresh-context-repro.cjs | tee "$RUN/guard.log" ;;
    ui-editor-tools) node tests/frame/editor-tools-ux.cjs | tee "$RUN/guard.log" ;;
    ui-image-guidance) node tests/quill-image-guidance/ui-image-guidance.cjs | tee "$RUN/guard.log" ;;
    ui-alt-warning) node tests/guard-media/ui-alt-warning.cjs | tee "$RUN/guard.log" ;;
    gallery) python3 tests/guard-gallery/http-gallery.py | tee "$RUN/guard.log" ;;
    ui-gallery) node tests/guard-gallery/ui-gallery.cjs | tee "$RUN/guard.log" ;;
    ux-gallery) node tests/frame/gallery-picker-ux.cjs | tee "$RUN/guard.log" ;;
    users) python3 tests/guard-users/http-users.py | tee "$RUN/guard.log" ;;
    users-validation) python3 tests/guard-users/http-users.py validation | tee "$RUN/guard.log" ;;
    ui-users) node tests/guard-users/ui-users.cjs | tee "$RUN/guard.log" ;;
    profile) python3 tests/guard-profile/http-profile.py | tee "$RUN/guard.log" ;;
    profile-validation) python3 tests/guard-profile/http-profile.py validation | tee "$RUN/guard.log" ;;
    profile-nondb) python3 tests/guard-profile/http-profile.py nondb | tee "$RUN/guard.log" ;;
    ui-profile) node tests/guard-profile/ui-profile.cjs | tee "$RUN/guard.log" ;;
    paragraph-style) python3 tests/guard-paragraph-design/http-paragraph-design.py | tee "$RUN/guard.log" ;;
    ui-paragraph-style) node tests/guard-paragraph-design/ui-paragraph-design.cjs | tee "$RUN/guard.log" ;;
    heading-style) python3 tests/guard-heading-design/http-heading-design.py | tee "$RUN/guard.log" ;;
    ui-heading-style) node tests/guard-heading-design/ui-heading-design.cjs | tee "$RUN/guard.log" ;;
    starter-init) python3 tests/guard-starter-init/http-starter-init.py | tee "$RUN/guard.log" ;;
    starter-init-existing) python3 tests/guard-starter-init/http-starter-init.py existing | tee "$RUN/guard.log" ;;
    media-limit-transition)
        export GUARD_MEDIA_LIMIT_STATE="$RUN/limit-state.json"
        python3 tests/guard-image-controls/http-media-limit-transition.py prepare | tee "$RUN/guard-prepare.log"
        export KERN_MEDIA_MAX_UPLOAD_BYTES=100000 KERN_MEDIA_MAX_DIMENSION=800 KERN_MEDIA_MAX_PIXELS=300000
        restart_admin lower
        python3 tests/guard-image-controls/http-media-limit-transition.py lower | tee "$RUN/guard-lower.log"
        export KERN_MEDIA_MAX_UPLOAD_BYTES=invalid
        restart_admin invalid
        python3 tests/guard-image-controls/http-media-limit-transition.py invalid | tee "$RUN/guard-invalid.log"
        ;;
esac
# Focused UX checks deliberately author a private draft only; they do not
# claim a static publication or outage acceptance. The full UI gate does.
if [[ ( "$MODE" == ux-image-controls || "$MODE" == ui-fresh-context || "$MODE" == ui-editor-tools || "$MODE" == ui-image-guidance || "$MODE" == ux-gallery || "$MODE" == users-validation || "$MODE" == ui-users || "$MODE" == profile-validation || "$MODE" == profile-nondb || "$MODE" == ui-profile ) && ! -L "$KERN_RELEASE_ROOT/current" ]]; then
    echo "Focused private draft UX only; no selected static release in this fresh runtime."
    exit 0
fi
# Compare independent origin responses including status and digest of each
# intended route before/after stopping both actual PHP and PostgreSQL.
snapshot() {
python3 - "$STATICPORT" "$KERN_RELEASE_ROOT" <<'PY'
import hashlib,http.client,json,pathlib,sys
active=pathlib.Path(sys.argv[2], "current").resolve(strict=True)
manifest=json.loads((active.parent / "manifest.json").read_text())
paths=sorted(set(manifest["routes"])|set(manifest["redirects"])|set(manifest["asset_sha256"])|{"/sitemap.xml","/robots.txt","/news/guard-private","/manifest.json"})
out={}
for path in paths:
    c=http.client.HTTPConnection("127.0.0.1",int(sys.argv[1]),timeout=5)
    c.request("GET",path);r=c.getresponse();out[path]=[r.status,r.getheader("Location"),hashlib.sha256(r.read()).hexdigest()];c.close()
    if path in manifest["routes"]: assert out[path][0]==manifest["routes"][path]["status"]
    if path in manifest["redirects"]: assert out[path][:2]==[manifest["redirects"][path]["status"],manifest["redirects"][path]["location"]]
assert out["/"][0]==200 and out["/news/guard-private"][0]==404 and out["/manifest.json"][0]==404
print(json.dumps(out,sort_keys=True))
PY
}
snapshot > "$RUN/before-outage.json"
kill -TERM "$APID" "$PGPID"; wait "$APID" 2>/dev/null || true; wait "$PGPID" 2>/dev/null || true
if pg_isready -q -h 127.0.0.1 -p "$PGPORT"; then echo 'FAIL database still answering'; exit 1; fi
if curl --noproxy '*' -fsS --max-time 2 "$GUARD_ADMIN_ORIGIN/up" >/dev/null 2>&1; then echo 'FAIL admin still answering'; exit 1; fi
PIDS=("$SPID")
snapshot > "$RUN/after-outage.json"
cmp "$RUN/before-outage.json" "$RUN/after-outage.json"
echo 'PASS entire active manifest origin status/Location/digests unchanged with actual Laravel PHP and PostgreSQL stopped.'
