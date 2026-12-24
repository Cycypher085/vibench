#!/usr/bin/env bash
# bash landing-design/publish/ci/build.sh MODE CODE PAGES OUT
#
# Builds what a run of .github/workflows/site-deploy.yml publishes, and runs the website's tests on it.
#   MODE   what plan.ts decided: worker, all or check
#   CODE   a checkout of the commit of the Worker's code, with its dependencies installed
#   PAGES  a checkout of the commit of the pages; the same folder when it is the same commit
#   OUT    gets dist/, worker/index.js (the bundle the tests ran on) and wrangler.jsonc
# Everything that belongs to a commit is built with the scripts of that commit. Wrangler is the one of the checkout this
# script is in, or WRANGLER. Needs uv, and Chromium for the tests. Has no credential: other people's code runs here.
set -euo pipefail

mode=$1
code=$(cd "$2" && pwd)
pages=$(cd "$3" && pwd)
mkdir -p "$4"
out=$(cd "$4" && pwd)
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
export WRANGLER=${WRANGLER:-$here/../node_modules/.bin/wrangler}
export WRANGLER_SEND_METRICS=false PYTHONDONTWRITEBYTECODE=1

python() { uv run --no-project python -B "$@"; }

# The pages that are served went out as they are committed, also when their sources were already ahead of them.
as_committed() {
  (cd "$1/landing-design" && python -c '
import sys
sys.path.insert(0, ".")
from docs.build import OUT, source_hash
(OUT / ".source-hash").write_text(source_hash())')
}

# What goes out for the first time has to be what its sources give. Pages held back on purpose are stale here.
as_generated() {
  (
    cd "$1"
    uv run landing-design/docs/build.py
    if ! git diff --exit-code --stat -- landing-design/docs/html; then
      echo '::error::提交里的 docs/html 不是从它的源文件生成的。文档有意没发时不能发全部，见 landing-design/docs/README.md' >&2
      exit 1
    fi
  )
}

assemble() { (cd "$1/landing-design/publish" && python assemble.py); }

if [ "$mode" = all ]; then
  as_generated "$pages"
else
  as_committed "$pages"
fi
assemble "$pages"
# The tests of the Worker open the pages of its own commit.
if [ "$code" != "$pages" ]; then
  as_committed "$code"
  assemble "$code"
fi

rm -rf "${out:?}/dist" "${out:?}/worker" "${out:?}/bundle"
cp -R "$pages/landing-design/publish/dist" "$out/dist"
cp "$code/landing-design/publish/wrangler.jsonc" "$out/wrangler.jsonc"

cd "$code/landing-design/publish"
"$WRANGLER" deploy --dry-run --outdir "$out/bundle"
mkdir "$out/worker"
mv "$out/bundle/index.js" "$out/worker/index.js"
rm -rf "${out:?}/bundle"

if [ "$mode" != check ]; then
  node --test test/*.test.ts
  TRIAL_BUNDLE="$out/worker/index.js" node --test test/workerd.mjs
fi
