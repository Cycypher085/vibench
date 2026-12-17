import { createHash } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { checkSubmittedFiles } from '../src/domain/issue-sessions/submissions.ts';
import { appliedReport, turnEnded } from './support/applied-report.ts';
import { startSession, startTestServer } from './support/harness.ts';

function file(path: string, name = path.split('/').at(-1)!) {
  const bytes = Buffer.from('<html><script>opaque bytes</script></html>');
  return { path, name, bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null };
}

for (const kind of ['evidence', 'artifacts'] as const) describe(`${kind}: unrestricted extensions`, () => {
  it('zip, extensionless and uppercase files are stored and safely served, preserving HTML/SVG sandboxing', async () => {
    const server = await startTestServer();
    const { sessionId, issue } = await startSession(server);
    await turnEnded(server, sessionId);
    const names = ['bundle.zip', 'README', 'BUNDLE.ZIP', 'PAGE.HTML', 'IMAGE.SVG'];
    const files = names.map(name => file(`${issue.run.session.cwd}/${name}`));
    appliedReport(server, sessionId, {
      development: 'none', verification: kind === 'evidence' ? 'done' : 'none', conclusion: '文件已交',
      ...(kind === 'evidence' ? { verdict: 'pass' as const, evidence: files } : { title: '文件', artifacts: files }),
    });
    const list = await server.api.get(`/api/issues/${issue.id}/submissions`);
    const refs = list.body.submissions.find((s: any) => s.kind === (kind === 'evidence' ? 'verification' : 'artifacts')).files;
    expect(refs.map((ref: any) => ref.name)).toEqual(names);
    for (const [index, ref] of refs.entries()) {
      const response = await fetch(`${server.url}/api/issues/${issue.id}/files/${ref.id}`, { headers: server.api.headers() });
      expect(response.status).toBe(200);
      expect(Buffer.from(await response.arrayBuffer())).toEqual(files[index]!.bytes);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      if (index < 3) {
        expect(ref.mime).toBe('application/octet-stream');
        expect(response.headers.get('Content-Type')).toBe('application/octet-stream');
        expect(response.headers.get('Content-Disposition')).toMatch(/^attachment;/);
        expect(response.headers.get('Content-Security-Policy')).toBe('sandbox');
      } else {
        expect(response.headers.get('Content-Disposition')).toMatch(/^inline;/);
        expect(response.headers.get('Content-Security-Policy')).toBe("sandbox allow-scripts; frame-ancestors 'self'");
        expect(response.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
      }
    }
  });

  it('still refuses files outside the session cwd regardless of extension', async () => {
    const server = await startTestServer();
    const { sessionId } = await startSession(server);
    await turnEnded(server, sessionId);
    const files = [file('/outside/bundle.zip')];
    expect(() => appliedReport(server, sessionId, {
      development: 'none', verification: kind === 'evidence' ? 'done' : 'none', conclusion: '文件已交',
      ...(kind === 'evidence' ? { verdict: 'pass' as const, evidence: files } : { title: '文件', artifacts: files }),
    })).toThrowError(expect.objectContaining({ code: 'invalid_report' }));
  });

  it('keeps count, size, reserved-name and duplicate-name limits', () => {
    const check = (files: ReturnType<typeof file>[]) => checkSubmittedFiles(files);
    const files = Array.from({ length: 21 }, (_, i) => file(`/repo/${i}.zip`));
    expect(() => check(files.slice(0, 20))).not.toThrow();
    expect(() => check(files)).toThrowError(expect.objectContaining({ code: 'file_too_large' }));
    expect(() => check([{ ...files[0]!, size: 50 * 1024 * 1024 + 1 }])).toThrowError(expect.objectContaining({ code: 'file_too_large' }));
    expect(() => check([file('/repo/a.zip', 'verification-report.md')])).toThrowError(expect.objectContaining({ code: 'invalid_file_name' }));
    expect(() => check([file('/repo/a.zip', 'same'), file('/repo/README', 'same')])).toThrowError(expect.objectContaining({ code: 'invalid_file_name' }));
  });
});

it('reports still require Markdown', () => {
  expect(() => checkSubmittedFiles([], file('/repo/report.zip'))).toThrowError(expect.objectContaining({ code: 'file_type_not_allowed' }));
});
