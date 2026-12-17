// Q9: where do --asset directories live inside a compiled binary, and can node:fs read and stat them
// (drizzle's readMigrationFiles uses readdirSync/readFileSync; sirv uses statSync and createReadStream)?
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dir;
const out: Record<string, unknown> = {
  importMetaDir: root,
  importMetaDirname: import.meta.dirname,
  execPath: process.execPath,
};
for (const candidate of [join(root, 'drizzle'), join(root, 'web'), '/$bunfs/root/drizzle', '/$bunfs/root/web']) {
  out[candidate] = existsSync(candidate) ? readdirSync(candidate).length : 'missing';
}
const web = join(root, 'web');
if (existsSync(web)) {
  out.webTop = readdirSync(web).slice(0, 12);
  out.drizzleTop = readdirSync(join(root, 'drizzle')).slice(0, 3);
  out.drizzleFirst = readdirSync(join(root, 'drizzle', readdirSync(join(root, 'drizzle')).sort()[0]!));
  try {
  const index = join(web, 'index.html');
  out.indexStat = { size: statSync(index).size, isFile: statSync(index).isFile(), mtime: statSync(index).mtimeMs };
  out.indexRead = readFileSync(index, 'utf8').slice(0, 15);
  out.streamBytes = await new Promise<number>((resolve, reject) => {
    let n = 0;
    createReadStream(index)
      .on('data', (c) => (n += c.length))
      .on('end', () => resolve(n))
      .on('error', reject);
  });
  out.recursiveCount = (readdirSync(web, { recursive: true }) as string[]).length;
  } catch (error) {
    out.error = String(error);
  }
}
console.log(JSON.stringify(out));
