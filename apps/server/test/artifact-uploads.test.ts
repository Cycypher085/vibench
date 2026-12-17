import { createHash } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { checkArtifactTitle, checkSubmittedFiles } from '../src/domain/issue-sessions/submissions.ts';
import { appliedReport, turnEnded } from './support/applied-report.ts';
import { startTestServer, startSession } from './support/harness.ts';
const MiB = 1024 * 1024;
function file(path = '/tmp/report.md', text = '# 调研结果', name = path.split('/').at(-1)!) {
  const bytes = Buffer.from(text);
  return { path, name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null, bytes };
}
type UploadFile = ReturnType<typeof file>;
describe('Reporter 交的产物', () => {
  it.each([
    ['空白标题', ' \t ', [file()], 422, 'invalid_file_name'],
    ['换行标题', 'a\nb', [file()], 422, 'invalid_file_name'],
    ['回车标题', 'a\rb', [file()], 422, 'invalid_file_name'],
    ['81 字标题', '字'.repeat(81), [file()], 422, 'invalid_file_name'],
    ['21 个文件', '调研', Array.from({ length: 21 }, (_, n) => file(`/tmp/${n}.txt`)), 413, 'file_too_large'],
    ...['verification-list.md', 'verification-report.md', 'review-report.md', ' ', 'a\nb', '.', '..'].map((name) => [
      `文件名 ${JSON.stringify(name)}`,
      '调研',
      [file('/tmp/a.md', 'a', name)],
      422,
      'invalid_file_name',
    ]),
    [
      '同一次重名',
      '调研',
      [file('/tmp/a.md', 'a', 'same'), file('/tmp/b.md', 'b', 'same')],
      422,
      'invalid_file_name',
    ],
    ['超过 50 MiB', '调研', [{ ...file(), size: 50 * MiB + 1 }], 413, 'file_too_large'],
  ] as [string, string, UploadFile[], number, string][])(
    '标准 6：%s 整次拒绝，不留任何记录',
    (_, title, files, status, code) => {
      expect(() => {
        checkArtifactTitle(title);
        checkSubmittedFiles(files);
      }).toThrowError(expect.objectContaining({ status, code }));
    },
  );

  it.each(['.', '..'])('文件名 %j：产物和证据都整次拒绝，不留任何记录（URL 会规整这个路径段，按名字读不回来）', async (name) => {
    const server = await startTestServer(); const { sessionId, issue } = await startSession(server); await turnEnded(server, sessionId);
    const shot = (text: string) => file(issue.run.session.cwd + '/shot.png', text, name);
    for (const input of [
      { development: 'none' as const, verification: 'none' as const, conclusion: '产物', title: '图', artifacts: [shot('a')] },
      { development: 'none' as const, verification: 'done' as const, verdict: 'pass' as const, conclusion: '通过', evidence: [shot('b')] },
    ])
      expect(() => appliedReport(server, sessionId, input)).toThrowError(expect.objectContaining({ status: 422, code: 'invalid_file_name', message: expect.stringContaining('不能是 . 或 ..') }));
    expect((await server.api.get(`/api/issues/${issue.id}/submissions`)).body.submissions).toEqual([]);
  });

  it('生效的产物保留顺序、原样的字节和每一版；sha256 没变的不加版本', async () => {
    const server = await startTestServer(); const { sessionId, issue } = await startSession(server); await turnEnded(server, sessionId);
    const path = issue.run.session.cwd + '/research.md';
    for (const text of ['first', 'second', 'second']) appliedReport(server, sessionId, { development: 'none', verification: 'none', conclusion: '研究完成', title: '  研究  ', artifacts: [file(path, text)] });
    const list = (await server.api.get(`/api/issues/${issue.id}/submissions`)).body.submissions.filter((s: any) => s.kind === 'artifacts');
    expect(list).toHaveLength(2); expect(list.map((s: any) => [s.number, s.title])).toEqual([[1, '  研究  '], [2, '  研究  ']]);
    expect(list.map((s: any) => s.files[0].artifact.version)).toEqual([1, 2]);
    for (const [index, submission] of list.entries()) {
      const response = await fetch(`${server.url}/api/issues/${issue.id}/files/${submission.files[0].id}`, { headers: server.api.headers() });
      expect(await response.text()).toBe(index ? 'second' : 'first');
    }
    expect((await server.api.get('/api/issues/absent/submissions')).status).toBe(404);
    const activities = (await server.api.get(`/api/issues/${issue.id}/activities`)).body.activities;
    expect(activities.filter((a: any) => a.kind === 'artifacts_submitted').map((a: any) => a.data)).toEqual(
      list.map((s: any) => ({ submissionId: s.id, title: '  研究  ', count: 1 })),
    );
  });
});
