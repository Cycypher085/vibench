import fcntl
from pathlib import Path
import sys

with (Path(sys.argv[1]) / '.publish.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    print('locked', flush=True)
    sys.stdin.read()
