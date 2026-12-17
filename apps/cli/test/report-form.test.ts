import { afterAll, afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fakeServer } from './support/fake-server.ts';
import { run, sessionEnv, tempDir } from './support/run.ts';

const server = fakeServer();
const work = tempDir('vibench-plan-');
const root = realpathSync(work.path);
const base = ['report', '--development', 'none', '--verification', 'none', '--conclusion', '规划完成'];
const plan = '  # 规划\n\n原样内容。  \n';
for (const name of ['plan.md', 'verification.md', 'review.md', 'proof.png', 'artifact.md']) writeFileSync(join(root, name), name === 'plan.md' ? plan : name);
writeFileSync(join(root, 'wrong.txt'), plan);
writeFileSync(join(root, 'over.md'), new Uint8Array(1024 * 1024 + 1));
writeFileSync(join(root, 'limit.md'), new Uint8Array(1024 * 1024));
mkdirSync(join(root, 'directory.md'));
const call = (flags: string[]) => run(flags, sessionEnv(server.url), undefined, root);
afterEach(() => { server.requests.length = 0; server.reports.length = 0; });
afterAll(() => { server.stop(); work.remove(); });

test('uploads plan between review report and evidence regardless of flag order', async () => {
  const result = await call(['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '完成',
    '--artifact', 'artifact.md', '--title', '文件', '--evidence', 'proof.png', '--plan', 'plan.md',
    '--review-report', 'review.md', '--report', 'verification.md']);
  expect(result.code).toBe(0);
  expect(server.requests.map(r => [r.method, r.path])).toEqual([['POST', '/agent/v1/reports']]);
  const submission = server.reports[0]!;
  const manifest = JSON.parse(submission.fields.manifest!);
  expect(Object.keys(manifest).filter(key => ['report', 'reviewReport', 'plan', 'evidence', 'artifacts'].includes(key))).toEqual(['report', 'reviewReport', 'plan', 'evidence', 'artifacts']);
  expect(submission.parts.map(part => part.filename)).toEqual(['verification.md', 'review.md', 'plan.md', 'proof.png', 'artifact.md'].map(name => join(root, name)));
  expect(manifest.plan).toMatchObject({ path: join(root, 'plan.md'), name: 'plan.md', size: Buffer.byteLength(plan), sha256: createHash('sha256').update(plan).digest('hex') });
  expect(Buffer.from(submission.parts[2]!.bytes).toString()).toBe(plan);
});

test.each(['wrong.txt', 'over.md', 'missing.md', 'directory.md'])('rejects invalid plan %s locally without sending requests', async name => {
  const result = await call([...base, '--plan', name]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain(name);
  expect(server.requests).toHaveLength(0);
});

test('uploads an exact 1 MiB plan in full without verification or artifacts', async () => {
  expect((await call([...base, '--plan', 'limit.md'])).code).toBe(0);
  expect(server.reports[0]!.parts[0]!.bytes.length).toBe(1024 * 1024);
});

test('plan name does not reserve an artifact name, but paths cannot repeat across roles', async () => {
  expect((await call([...base, '--plan', 'plan.md', '--artifact', 'artifact.md', '--name', 'artifact.md=plan.md', '--title', '产物'])).code).toBe(0);
  server.requests.length = 0;
  expect((await call([...base, '--plan', 'plan.md', '--artifact', './plan.md', '--title', '产物'])).code).toBe(1);
  expect(server.requests).toHaveLength(0);
});
