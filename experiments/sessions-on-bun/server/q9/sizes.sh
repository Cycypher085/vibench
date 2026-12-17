#!/usr/bin/env bash
# Q9: unpacked and tar.gz sizes of the packaging layouts, next to an installed package of today.
# Layouts are assembled from build.sh's output as symlink-free copies under <out>/layouts/.
# Run: q9/sizes.sh <out dir from build.sh> <installed version dir, e.g. ~/.vibench/versions/X>
set -euo pipefail
OUT="${1:?usage: sizes.sh <out> <installed version dir>}"
CURRENT="${2:?usage: sizes.sh <out> <installed version dir>}"
L="$OUT/layouts"
rm -rf "${L:?}"
mkdir -p "$L"
S="$OUT/stage"

mk() { # layout name, then pairs of <source> <dest relative path>
  local name="$1"
  shift
  mkdir -p "$L/$name"
  while [ $# -gt 0 ]; do
    mkdir -p "$(dirname "$L/$name/$2")"
    cp -R "$1" "$L/$name/$2"
    shift 2
  done
}
# A: three binaries, migrations and Web on disk
mk A-three "$OUT/server" bin/vibench-server "$OUT/dispatcher" bin/vibench-dispatcher "$OUT/cli" bin/vibench "$S/drizzle" server/drizzle "$S/web" web
# B: one binary (migrations embedded), Web on disk: embedded Web crashes sirv (smoke.jsonl)
mk B-one "$OUT/multi-embedded" bin/vibench "$S/web" web
# B': one binary, nothing embedded
mk B-one-disk "$OUT/multi" bin/vibench "$S/drizzle" server/drizzle "$S/web" web
# C: server + cli in one (migrations embedded), dispatcher separate, Web on disk
mk C-two "$OUT/server-cli-embedded" bin/vibench "$OUT/dispatcher" bin/vibench-dispatcher "$S/web" web

row() { # label dir
  local bytes gz
  bytes=$(find "$2" -type f -exec stat -f %z {} + | awk '{s+=$1} END {print s}')
  gz=$(tar -C "$2" -cf - . | gzip -6 | wc -c | tr -d ' ')
  echo "{\"layout\":\"$1\",\"unpackedBytes\":$bytes,\"tarGzBytes\":$gz}"
}
row current-installed "$CURRENT"
for d in A-three B-one B-one-disk C-two; do row "$d" "$L/$d"; done
for f in dispatcher multi multi-embedded; do
  echo "{\"single\":\"$f\",\"bytes\":$(stat -f %z "$OUT/$f"),\"gzBytes\":$(gzip -6 -c "$OUT/$f" | wc -c | tr -d ' ')}"
done
