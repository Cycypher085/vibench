// Q10, third pass, M4: every node:sqlite connection on a file writes its WAL back before close(), standing in for
// the rule the spec sets for the places that use the file after closing. Loaded with `bun test --preload`, so it
// covers them all at once; the pass only tells whether the failures it covers are all M4.
// Bun 1.4.2: close() with a statement still alive (drizzle keeps them) leaves a zombie connection; the real close
// happens when the statements are garbage-collected, and only then are -wal and -shm removed, racing whoever opens
// the file meanwhile (repro: tmp/.../rl-p4-bunrun/repro/deferred-close.ts). `wal_checkpoint(TRUNCATE)` empties the
// WAL but leaves both files to that late close; `journal_mode = DELETE` removes them at once. Q10_CLOSE=checkpoint
// keeps the weaker variant for comparison.
import { DatabaseSync } from 'node:sqlite';

const variant = process.env.Q10_CLOSE ?? 'delete';
const close = DatabaseSync.prototype.close;
DatabaseSync.prototype.close = function (this: DatabaseSync) {
  if (this.isOpen) {
    try {
      // Fails (busy) while another connection has the file open: then fall back to the checkpoint.
      if (variant === 'delete') this.exec('PRAGMA journal_mode = DELETE');
      else this.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      try {
        this.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // read-only or in-memory connections: nothing to write back
      }
    }
  }
  return close.call(this);
};
