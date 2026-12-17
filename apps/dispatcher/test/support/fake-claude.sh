#!/bin/sh
# claude_path of dispatcher.test.ts: answers the version probe. A checked-in file, because on macOS the first run of
# every new executable file waits for XProtect (0.2-0.4 s); this one is scanned once per checkout, not once per run.
echo "9.9.9 (Claude Code)"
