#!/bin/sh
# An Agent's command line in agent-update.test.ts: `--version` prints the file `version`, `update` runs the script
# `update.sh` (agent-cli.ts writes both). It is called by a link in the test's own directory, which is where it keeps
# its state: one checked-in executable for every test, because macOS scans each new one on its first run.
# With a file `wrapper` it is a wrapper instead: it runs the command line of its own name that PATH finds.
dir=$(dirname "$0")
if [ -e "$dir/wrapper" ]; then
  if [ -n "$FAKE_CLI_WRAPPED" ]; then
    echo 'the wrapper found itself' >&2
    exit 70
  fi
  export FAKE_CLI_WRAPPED=1
  exec "$(basename "$0")" "$@"
fi
inherited=$(env | sed -n 's/^\(VIBENCH_[A-Za-z0-9_]*\)=.*/\1/p' | tr '\n' ' ')
printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$1" "$$" "$HTTPS_PROXY" "$NO_PROXY" "$PATH" "$inherited" \
  "$AGY_CLI_DISABLE_AUTO_UPDATE" "${ANTHROPIC_API_KEY:+set}" >>"$dir/calls"
case "$1" in
  --version) cat "$dir/version" ;;
  update) . "$dir/update.sh" ;;
  *) exit 64 ;;
esac
