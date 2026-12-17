// Q5: the durability settings a connection ends up with after the server's openDatabase pragmas,
// without setting synchronous (the server does not set it).
// Run: node q5/pragmas.ts <dir> ; bun q5/pragmas.ts <dir>
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = process.argv[2];
if (!dir) throw new Error('usage: pragmas.ts <dir>');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const db = new DatabaseSync(join(dir, `pragmas-${typeof Bun !== 'undefined' ? 'bun' : 'node'}.sqlite`));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA busy_timeout = 5000');
const get = (name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get() as object)[0];
console.log(
  JSON.stringify({
    runtime,
    journal_mode: get('journal_mode'),
    synchronous: get('synchronous'),
    fullfsync: get('fullfsync'),
    checkpoint_fullfsync: get('checkpoint_fullfsync'),
    wal_autocheckpoint: get('wal_autocheckpoint'),
    journal_size_limit: get('journal_size_limit'),
    cache_size: get('cache_size'),
  }),
);
db.close();
