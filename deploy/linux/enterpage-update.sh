#!/usr/bin/env bash
# enterpage-update: installs or updates enterpage from a GitHub release.
#
#   enterpage-update                     newest release from GitHub (if newer than the installed one)
#   enterpage-update --force             reinstall the newest release
#   enterpage-update --from-file X.tgz   install a downloaded bundle (first installation, offline)
#
# Flow: download, verify SHA-256, unpack into a new release directory, switch the "current"
# symlink, restart the service, wait until /healthz reports the new version.
# If that fails, it switches back to the previous release and restarts again.
#
# Settings: /etc/enterpage/update.env (see update.env.example). Runs as root (systemd timer).

set -euo pipefail
umask 022

CONFIG="${ENTERPAGE_UPDATE_CONFIG:-/etc/enterpage/update.env}"

log() { printf 'enterpage-update: %s\n' "$*"; }
die() {
  log "FEHLER: $*" >&2
  exit 1
}

# Read KEY=VALUE lines without executing the file (it is never sourced).
if [[ -f "$CONFIG" ]]; then
  if [[ "$(id -u)" == "0" && -n "$(find "$CONFIG" -perm /022 2>/dev/null)" ]]; then
    die "$CONFIG darf nur für root schreibbar sein"
  fi
  while IFS='=' read -r key value; do
    [[ "$key" =~ ^ENTERPAGE_[A-Z_]+$ ]] || continue
    value="${value%\"}"
    value="${value#\"}"
    # Environment variables win over the file.
    if [[ -z "${!key:-}" ]]; then export "$key=$value"; fi
  done < <(grep -E '^[A-Z_]+=' "$CONFIG" || true)
fi

HOME_DIR="${ENTERPAGE_HOME:-/opt/enterpage}"
REPO="${ENTERPAGE_REPO:-}"
TOKEN="${ENTERPAGE_GITHUB_TOKEN:-}"
HEALTH_URL="${ENTERPAGE_HEALTH_URL:-http://127.0.0.1:8080/healthz}"
HEALTH_TIMEOUT="${ENTERPAGE_HEALTH_TIMEOUT:-60}"
KEEP="${ENTERPAGE_KEEP_RELEASES:-3}"
RESTART_CMD="${ENTERPAGE_RESTART_CMD:-systemctl restart enterpage}"
SELF_PATH="${ENTERPAGE_SELF_PATH:-/usr/local/sbin/enterpage-update}"

FORCE=0
FROM_FILE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --force) FORCE=1 ;;
    --from-file)
      FROM_FILE="${2:-}"
      shift
      ;;
    -h | --help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *) die "Unbekannte Option: $1" ;;
  esac
  shift
done

for cmd in curl tar node; do command -v "$cmd" >/dev/null || die "$cmd fehlt"; done

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

mkdir -p "$HOME_DIR/releases"

# Only one run at a time.
if command -v flock >/dev/null; then
  exec 9>"$HOME_DIR/.update.lock"
  flock -n 9 || die "Ein anderes Update läuft bereits"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

installed=""
if [[ -f "$HOME_DIR/current/VERSION" ]]; then installed="$(cat "$HOME_DIR/current/VERSION")"; fi

# ------------------------------------------------------------------ fetch bundle
bundle="$WORK/bundle.tar.gz"
expected=""
if [[ -n "$FROM_FILE" ]]; then
  [[ -f "$FROM_FILE" ]] || die "Datei nicht gefunden: $FROM_FILE"
  cp "$FROM_FILE" "$bundle"
  if [[ -f "$FROM_FILE.sha256" ]]; then
    [[ "$(sha256 "$bundle")" == "$(cut -d' ' -f1 "$FROM_FILE.sha256")" ]] || die "Prüfsumme stimmt nicht"
    log "Prüfsumme ok"
  else
    log "Keine .sha256-Datei neben dem Paket, Prüfsumme nicht geprüft"
  fi
else
  [[ -n "$REPO" ]] || die "ENTERPAGE_REPO fehlt (z. B. in $CONFIG)"
  # Never empty, so "${auth[@]}" is safe with set -u on every bash version.
  auth=(-H "X-GitHub-Api-Version: 2022-11-28")
  if [[ -n "$TOKEN" ]]; then auth+=(-H "Authorization: Bearer $TOKEN"); fi
  curl -fsSL "${auth[@]}" -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/$REPO/releases/latest" -o "$WORK/release.json" ||
    die "Release-Information von GitHub nicht abrufbar"

  # Version, URL of the bundle asset, URL of the checksum asset (API URLs work for private repos too).
  read -r tag bundle_url sum_url < <(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const v = String(r.tag_name || "").replace(/^v/, "");
    const find = (n) => (r.assets || []).find((a) => a.name === n)?.url || "-";
    console.log(v || "-", find(`enterpage-${v}.tar.gz`), find(`enterpage-${v}.tar.gz.sha256`));
  ' "$WORK/release.json")
  [[ "$tag" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Unerwartete Version: '$tag'"
  [[ "$bundle_url" != "-" && "$sum_url" != "-" ]] || die "Release $tag enthält kein Paket für Linux"

  if [[ "$tag" == "$installed" && "$FORCE" == "0" ]]; then
    log "Version $installed ist aktuell"
    exit 0
  fi
  log "Lade Version $tag (installiert: ${installed:-keine})"
  curl -fsSL "${auth[@]}" -H "Accept: application/octet-stream" "$bundle_url" -o "$bundle" || die "Download fehlgeschlagen"
  curl -fsSL "${auth[@]}" -H "Accept: application/octet-stream" "$sum_url" -o "$WORK/bundle.sha256" ||
    die "Download der Prüfsumme fehlgeschlagen"
  [[ "$(sha256 "$bundle")" == "$(cut -d' ' -f1 "$WORK/bundle.sha256")" ]] || die "Prüfsumme stimmt nicht"
  log "Prüfsumme ok"
  expected="$tag"
fi

# ------------------------------------------------------------------ unpack
mkdir -p "$WORK/unpack"
tar -xzf "$bundle" -C "$WORK/unpack" --no-same-owner
[[ -f "$WORK/unpack/enterpage/VERSION" && -f "$WORK/unpack/enterpage/dist/server/src/index.js" ]] || die "Paket unvollständig"
version="$(cat "$WORK/unpack/enterpage/VERSION")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Ungültige Version im Paket: '$version'"
[[ -z "$expected" || "$version" == "$expected" ]] || die "Paket enthält $version statt $expected"
if [[ "$version" == "$installed" && "$FORCE" == "0" && -z "$FROM_FILE" ]]; then
  log "Version $version ist bereits installiert"
  exit 0
fi

# A reinstall of the running version gets its own directory, so the rollback target stays intact.
name="$version"
if [[ -e "$HOME_DIR/releases/$name" ]]; then name="$version-$(date +%Y%m%d%H%M%S)"; fi
target="$HOME_DIR/releases/$name"
mv "$WORK/unpack/enterpage" "$target"
# Code belongs to root and is read-only for the service.
if [[ "$(id -u)" == "0" ]]; then chown -R root:root "$target"; fi
chmod -R go-w "$target"

# ------------------------------------------------------------------ switch and verify
previous=""
if [[ -L "$HOME_DIR/current" ]]; then previous="$(readlink "$HOME_DIR/current")"; fi

switch_to() {
  ln -sfn "$1" "$HOME_DIR/current.new"
  # Atomic on Linux (mv -T); plain replace elsewhere.
  if ! mv -Tf "$HOME_DIR/current.new" "$HOME_DIR/current" 2>/dev/null; then
    rm -f "$HOME_DIR/current.new" "$HOME_DIR/current"
    ln -s "$1" "$HOME_DIR/current"
  fi
}

healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) body
  while ((SECONDS < deadline)); do
    if body="$(curl -fsS --max-time 3 "$HEALTH_URL" 2>/dev/null)" && [[ "$body" == *"\"version\":\"$1\""* ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

read -r -a restart <<<"$RESTART_CMD"

log "Aktiviere $version"
switch_to "releases/$name"
"${restart[@]}" || log "Neustart meldet einen Fehler"

if healthy "$version"; then
  log "Version $version läuft"
else
  log "Version $version wird nicht gesund, gehe zurück"
  if [[ -n "$previous" ]]; then
    switch_to "$previous"
    "${restart[@]}" || true
    rm -rf "$target"
    die "Update auf $version fehlgeschlagen, wieder auf ${previous#releases/}"
  fi
  die "Update auf $version fehlgeschlagen, keine vorherige Version vorhanden"
fi

# ------------------------------------------------------------------ housekeeping
# The updater updates itself from the new release.
new_self="$target/deploy/linux/enterpage-update.sh"
if [[ -f "$new_self" && -f "$SELF_PATH" && -w "$SELF_PATH" ]] && ! cmp -s "$new_self" "$SELF_PATH"; then
  install -m 0755 "$new_self" "$SELF_PATH"
  log "Update-Skript aktualisiert"
fi

# Keep ENTERPAGE_KEEP_RELEASES releases: always the active and the previous one, plus the newest others.
kept=0
while IFS= read -r dir; do
  [[ "releases/$dir" == "releases/$name" || "releases/$dir" == "$previous" ]] && continue
  kept=$((kept + 1))
  if ((kept > KEEP - 2)); then rm -rf "${HOME_DIR:?}/releases/$dir"; fi
done < <(ls -1t "$HOME_DIR/releases")

log "Fertig"
