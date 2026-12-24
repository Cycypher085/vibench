#!/bin/bash
# Tries a package on a throwaway machine of GitHub's the way a user would, and stops at the first thing that is wrong.
#
#   accept.sh <folder with the package and its release.json> <previous stable version> <folder for logs> [scenario...]
#
# Scenarios, by default both and in this order:
#   upgrade  the previous version from the website, setup, upgrade to the package, rollback, upgrade again, uninstall
#   fresh    the package with its own installer, setup
#
# It installs into the home folder and uninstalls with all data, so it only runs in GitHub Actions and only where there
# is no Vibench. A package that is not signed needs VIBENCH_ALLOW_SIGNER_CHANGE=1. Works with macOS's own bash 3.2.
set -euo pipefail

fail() {
  printf '::error::%s\n' "$1"
  exit 1
}

home=$HOME/.vibench
[ "${GITHUB_ACTIONS:-}" = true ] || fail 'accept.sh deletes ~/.vibench: it only runs in GitHub Actions'
[ ! -e "$home" ] || fail "$home is there already: this is not a throwaway machine"

here=$(cd "$(dirname "$0")" && pwd)
package=$(ls "$1"/vibench-*-darwin-arm64.tar.gz)
version=$(basename "$package" | sed -E 's/^vibench-(.*)-darwin-arm64\.tar\.gz$/\1/')
previous=$2
logs=$3
shift 3
[ $# -gt 0 ] || set -- upgrade fresh
bin=$home/bin/vibench

mkdir -p "$logs"
trap 'cp -R "$home/logs" "$logs/" 2> /dev/null || true' EXIT

step() { printf '\n=== %s (%ss)\n' "$1" "$SECONDS"; }

setup() {
  step 'setup'
  local password
  password=$(uuidgen)
  # The account, its password twice, 3 = no relay.
  printf '%s\n' accept "$password" "$password" 3 | "$bin" setup --yes --claude-proxy none
}

# Both services run <version>, this Mac's own device is online, and the page answers.
healthy() {
  python3 -I "$here/healthy.py" "$bin" "$1"
  curl -fsS -o /dev/null -w 'page: HTTP %{http_code}, %{size_download} bytes\n' http://127.0.0.1:4638/welcome
}

upgrade() {
  step "$previous from the website"
  curl -fsSL https://vibench.dev/install.sh | sh -s -- --version "$previous" --no-setup
  setup
  healthy "$previous"
  step "upgrade to $version"
  "$bin" upgrade --from "$package" --yes
  healthy "$version"
  step "rollback to $previous"
  "$bin" rollback --yes
  healthy "$previous"
  step "upgrade to $version again"
  "$bin" upgrade --from "$package" --yes
  healthy "$version"
  step 'uninstall with all data'
  "$bin" uninstall --purge-data --yes
  [ ! -e "$home" ] || fail "uninstall left $(ls -A "$home")"
  if launchctl list | grep com.vibench; then fail 'uninstall left a service'; fi
}

fresh() {
  step "$version with its own installer"
  sh "$here/../install.sh" --package "$package" --no-setup
  setup
  healthy "$version"
}

sw_vers
for scenario in "$@"; do
  case $scenario in
    upgrade | fresh) "$scenario" ;;
    *) fail "no such scenario: $scenario" ;;
  esac
done
step 'done'
