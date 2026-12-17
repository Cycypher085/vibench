#!/bin/bash
# 并发运行多个场景，每个场景的摘要写到 logs/<场景名>.summary.txt
# 用法：VIBENCH_SANDBOX=<目录> ./run-batch.sh <场景名>...
cd "$(dirname "$0")" || exit 1
mkdir -p logs
for scenario in "$@"; do
  pnpm tsx run.ts "$scenario" > "logs/$scenario.summary.txt" 2>&1 &
done
wait
for scenario in "$@"; do
  echo "===== $scenario ====="
  cat "logs/$scenario.summary.txt"
  echo
done
