#!/usr/bin/env bash
# Clone one reviewed local commit into the running stack, without history or remotes.
set -euo pipefail
if (( $# < 3 )); then
  echo '用法：clone-coordinator-project.sh <本地项目> <commit> <本遍目录名> [项目私有路径…]' >&2
  exit 2
fi
source_repo=$(cd "$1" && pwd -P)
commit=$(git -C "$source_repo" rev-parse --verify --end-of-options "$2^{commit}")
name=$3
shift 3
[[ "$name" =~ ^[a-zA-Z0-9_-]+$ ]] || { echo '目录名只接受字母、数字、下划线和连字符' >&2; exit 2; }

# Refuse before fetching objects: silently omitting a tracked file would change the baseline.
git -C "$source_repo" ls-tree -rz --name-only "$commit" | (
  while IFS= read -r -d '' path; do
    case "/$path/" in
      */.env/*|*/.env.*/*|*/*.env/*|*/.ssh/*|*/.aws/*|*/.npmrc/*|*/.netrc/*|*/*.key/*|*/*.pem/*|*/*.p12/*|*/*.pfx/*|*/credentials.json/*)
        printf '基线含可能的私有配置：%s\n' "$path" >&2; exit 1 ;;
    esac
    for private in "$@"; do
      if [[ "$path" == "$private" || "$path" == "$private/"* ]]; then
        printf '基线含项目私有路径：%s\n' "$path" >&2; exit 1
      fi
    done
  done
)
cd "$(dirname "$0")/.."
stack_root=$(pnpm --silent stack status --json | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).root')
dest="$stack_root/repos/$name"
mkdir "$dest"
git -C "$dest" init -q -b main
git -C "$dest" fetch -q --depth=1 --no-tags --no-write-fetch-head "$source_repo" "$commit"
git -C "$dest" reset -q --hard "$commit"
git -C "$dest" config user.name 'Coordinator Walkthrough'
git -C "$dest" config user.email 'coordinator@example.invalid'
printf '/tmp/\n' >> "$dest/.git/info/exclude"
printf '%s\n' "$dest"
