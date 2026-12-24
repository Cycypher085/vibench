#!/bin/sh
# claude_path of claude-inspect.test.ts: answers the version probe and leaves a child in its process group that stays
# until the file "leave" is beside this script (the test runs it through a link in a folder of its own). The child
# ignores SIGTERM from its first moment and holds none of the pipes, so the answer is complete at once. Checked in for
# the reason in fake-claude.sh.
trap '' TERM
(while [ ! -e "$(dirname "$0")/leave" ]; do sleep 0.05; done) </dev/null >/dev/null 2>&1 &
echo "9.9.9 (Claude Code)"
