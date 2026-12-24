// The lock of login.ts where open(2) has no O_EXLOCK: Linux ignores that flag, two opens both succeed
// (measured on Ubuntu 24.04, 2026-12-23). Loaded only when the lock is taken.
import { dlopen } from 'bun:ffi';

const LIBC = process.platform === 'darwin' ? 'libSystem.B.dylib' : 'libc.so.6';
/** <sys/file.h>, the same on both. */
const LOCK_EX = 2;
const LOCK_NB = 4;

/** Takes flock(2) on the open file; false when another holds it. The kernel drops it with the file, also on SIGKILL. */
export function tryLock(fd: number): boolean {
  const libc = dlopen(LIBC, { flock: { args: ['i32', 'i32'], returns: 'i32' } });
  try {
    return libc.symbols.flock(fd, LOCK_EX | LOCK_NB) === 0;
  } finally {
    libc.close();
  }
}
