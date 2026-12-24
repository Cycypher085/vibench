"""healthy.py <vibench> <version>: waits until both services run <version> and this Mac's own device is online.

For accept.sh, with the Python of macOS (3.9) and nothing else.
"""

from __future__ import annotations

import json
import subprocess
import sys
import time

SECONDS = 60


def problems(status: dict, version: str) -> list[str]:
    server = status.get('server') or {}
    devices = server.get('devices') or []
    services = status.get('services') or {}
    found = [
        f'{name} is {(services.get(name) or {}).get("state")}'
        for name in ('server', 'dispatcher')
        if (services.get(name) or {}).get('state') != 'running'
    ]
    if status.get('version') != version:
        found.append(f'installed version is {status.get("version")}')
    if server.get('version') != version:
        found.append(f'the Server says {server.get("version") or server.get("error")}')
    if not any(device.get('online') and device.get('version') == version for device in devices):
        seen = [(device.get('online'), device.get('version')) for device in devices]
        found.append(f'no device online on {version}: {seen}')
    return found


def main(vibench: str, version: str) -> int:
    deadline = time.monotonic() + SECONDS
    while True:
        run = subprocess.run([vibench, 'status', '--json'], capture_output=True, text=True)
        try:
            found = problems(json.loads(run.stdout), version)
        except json.JSONDecodeError:
            found = [f'status --json: exit {run.returncode} {run.stderr.strip()}']
        if not found:
            print(f'healthy: {version}, both services running, device online')
            return 0
        if time.monotonic() > deadline:
            print(run.stdout)
            print('not healthy: ' + '; '.join(found))
            return 1
        time.sleep(1)


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:]))
