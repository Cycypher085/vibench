#!/usr/bin/env bash
# Q6: all timing modes, three interleaved rounds, each started only when the 1-minute load is below LOAD_MAX;
# then the SIGKILL check. Output: <out>/bench.jsonl, <out>/kill.json.
# Run: q6/run-all.sh <out dir>   (LOAD_MAX defaults to 4)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:?usage: run-all.sh <out dir>}"
LOAD_MAX="${LOAD_MAX:-4}"
BUN="$(mise which bun)"
mkdir -p "$OUT"

load() { sysctl -n vm.loadavg | awk '{print $2}'; }
wait_low() {
  while awk -v l="$(load)" -v m="$LOAD_MAX" 'BEGIN { exit !(l >= m) }'; do sleep 20; done
}

for round in 1 2 3; do
  for mode in dispatcher normal full full-fullfsync; do
    wait_low
    work="$OUT/work-$round-$mode"
    rm -rf "${work:?}"
    line="$("$BUN" q6/bench.ts "$mode" "$work" 200 8192)"
    echo "{\"round\":$round,\"load1\":$(load),\"result\":$line}" >> "$OUT/bench.jsonl"
    rm -rf "${work:?}"
  done
done
wait_low
"$BUN" q6/kill.ts "$OUT/kill" 30 > "$OUT/kill.json"
echo "load at kill check: $(load)" >> "$OUT/kill.json.load"
