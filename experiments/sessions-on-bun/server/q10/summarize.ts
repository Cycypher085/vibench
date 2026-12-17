// Q10: totals and the failing files of one or more result files written by run.ts.
// Run: bun q10/summarize.ts <results dir> <tag> [<tag> …]   (tag: asis, shim, shim-noproxy, …)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...tags] = process.argv.slice(2);
if (!dir || tags.length === 0) throw new Error('usage: summarize.ts <results dir> <tag> [<tag> …]');

for (const tag of tags) {
  const rows = readFileSync(join(dir, `${tag}.jsonl`), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const total = {
    files: rows.length,
    passedFiles: 0,
    failedFiles: 0,
    killed: 0,
    pass: 0,
    fail: 0,
    errors: 0,
    seconds: 0,
  };
  for (const row of rows) {
    total.seconds += row.ms / 1000;
    total.pass += row.pass;
    total.fail += row.fail;
    total.errors += row.errors;
    if (row.killed) total.killed++;
    else if (row.exit === 0) total.passedFiles++;
    else total.failedFiles++;
  }
  total.seconds = Math.round(total.seconds);
  console.log(`## ${tag}`);
  console.log(JSON.stringify(total));
  for (const row of rows.filter((r) => r.exit !== 0).sort((a, b) => (a.file < b.file ? -1 : 1))) {
    const state = row.killed ? 'KILLED' : 'FAIL';
    console.log(
      `${state} ${row.file} ${row.pass}/${row.pass + row.fail} errors=${row.errors} ran=${row.ran} ${row.ms}ms`,
    );
  }
}
