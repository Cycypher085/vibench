import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import form from '../survey/form.json' with { type: 'json' };

const args = process.argv.slice(2);
const remote = args.at(-1) === '--remote';
if (remote) args.pop();
const [cmd, id] = args;
const list = cmd === 'list' && args.length === 1;
if (!list && !(cmd === 'done' && args.length === 2 && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)))) {
  throw Error('node answers.ts list [--remote] | done <id> [--remote]');
}
const sql = list
  ? `SELECT * FROM answers WHERE invited_at IS NULL AND id IN
 (SELECT MAX(id) FROM answers GROUP BY email COLLATE NOCASE)
 ORDER BY suspect, id DESC`
  : `UPDATE answers SET invited_at=CURRENT_TIMESTAMP WHERE id=${id} AND invited_at IS NULL RETURNING id`;

const config = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'));
const raw = execFileSync(
  remote ? 'cf' : 'pnpm',
  remote
    ? ['d1', 'query', config.d1_databases[0].database_id, '--sql', sql]
    : ['dlx', 'wrangler@4', 'd1', 'execute', 'DB', '--local', '--json', '--command', sql],
  { cwd: import.meta.dirname, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
);
const rows = JSON.parse(raw)[0].results;
function describe(answers: Record<string, unknown>) {
  const lines = [];
  for (const [id, q] of Object.entries(form.questions)) {
    const value = answers[id];
    const options: Record<string, string> = q.options;
    const label =
      q.type === 'counts'
        ? Object.entries(value as Record<string, string>).map(([k, n]) => options[k] + ' × ' + n)
        : [value].flat().map((k) => options[String(k)] ?? k);
    lines.push([q.title, label.join('、'), answers[id + '_other']].filter(Boolean).join('  '));
  }
  if (answers.message) lines.push(form.copy.message.text + '  ' + answers.message);
  return lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}
if (!list && !rows.length) throw Error('找不到这份答卷或已经发过');
if (list && !rows.length) console.log('没有待发答卷');
for (const row of rows) {
  if (!list) {
    console.log('已标记 #' + row.id);
    continue;
  }
  console.log('#%d %s UTC v%d %s %s', row.id, row.created_at, row.form_version, row.email, row.suspect ? '可疑' : '');
  const answers = JSON.parse(row.answers);
  console.log(row.form_version === form.version ? describe(answers) : answers);
}
