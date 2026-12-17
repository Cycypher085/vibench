#!/usr/bin/env bash
# Q9: build the three ways of packaging with `bun build --compile` and measure them.
#   A  three binaries: server, dispatcher, cli
#   B  one binary with three entries (q9/multi.ts)
#   C  server + cli in one (q9/server-cli.ts), dispatcher separate
# Each also as "embedded" (migrations and the Web's files inside the binary with --asset) where it has a server.
# The Web's files are a copy of an installed package's web/ (pass its path). Writes only under <out>.
# Run: q9/build.sh <out dir> <web dist dir>
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:?usage: build.sh <out dir> <web dist>}"
WEB="${2:?usage: build.sh <out dir> <web dist>}"
REPO="$(cd ../../.. && pwd)"
BUN="$(mise which bun)"
TARGET=bun-darwin-arm64
mkdir -p "$OUT"
EXP="$PWD"

# Assets are embedded under their path relative to the build's working directory, so build from a staging dir
# that holds drizzle/ and web/ next to each other.
STAGE="$OUT/stage"
rm -rf "${STAGE:?}"
mkdir -p "$STAGE"
cp -R "$REPO/apps/server/drizzle" "$STAGE/drizzle"
cp -R "$WEB" "$STAGE/web"

build() { # name entry [asset dirs...]
  local name="$1" entry="$2"
  shift 2
  local assets=()
  for a in "$@"; do assets+=("--asset=$a"); done
  local start end
  start=$(date +%s)
  (cd "$STAGE" && "$BUN" build --compile --target="$TARGET" ${assets[@]+"${assets[@]}"} "$entry" --outfile "$OUT/$name" > "$OUT/$name.build.log" 2>&1)
  end=$(date +%s)
  echo "{\"name\":\"$name\",\"bytes\":$(stat -f %z "$OUT/$name"),\"buildSeconds\":$((end - start))}" >> "$OUT/sizes.jsonl"
}

rm -f "$OUT/sizes.jsonl"
build server "$REPO/apps/server/src/main.ts"
build server-embedded "$REPO/apps/server/src/main.ts" drizzle web
# the dispatcher's own build embeds LICENSE.ws (apps/dispatcher/package.json); copy it in
cp "$REPO/apps/dispatcher/LICENSE.ws" "$STAGE/LICENSE.ws"
build dispatcher "$REPO/apps/dispatcher/src/main.ts" LICENSE.ws
build cli "$REPO/apps/cli/src/main.ts"
build multi "$EXP/q9/multi.ts" LICENSE.ws
build multi-embedded "$EXP/q9/multi.ts" LICENSE.ws drizzle web
build server-cli "$EXP/q9/server-cli.ts"
build server-cli-embedded "$EXP/q9/server-cli.ts" drizzle web
du -sk "$STAGE/drizzle" "$STAGE/web" | awk '{print "{\"name\":\"resource:" $2 "\",\"bytes\":" $1*1024 "}"}' | sed "s#$STAGE/##" >> "$OUT/sizes.jsonl"
cat "$OUT/sizes.jsonl"
