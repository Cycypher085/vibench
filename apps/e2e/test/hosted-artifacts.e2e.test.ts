// Artifacts read from their original path on the device, over the real relay: larger than the Server's
// 4 MiB device reads and the tunnel's 4 MiB−64 KiB queue (D1), downloaded at full speed through the
// relay's per-pair rate (D3), previewed and downloaded by the hosted Web, and a source failing mid-stream.
// A real Claude turn is followed by a real Reporter using the run CLI to submit the files. VIBENCH_E2E=1.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TUNNEL_LIMITS } from '@vibench/connection/tunnel';
import { filePath, type Api } from '../src/api.ts';
import { configureReporter } from '../src/reporter.ts';
import { HOSTED_DEVICE, HostedHarness, type Session } from '../src/hosted/harness.ts';
import { solidPng } from '../src/png.ts';
import { e2eSelection } from '../src/selection.ts';
import { TransportError } from '../src/tunnel/device.ts';
import type { FileRef } from '../src/types.ts';
import { waitFor } from '../src/wait.ts';

const ENABLED = e2eSelection().claude;
const MINUTE = 60_000;
const MiB = 1024 * 1024;
/** The tunnel's queue minus what is kept for control frames: one record over it used to fail (D1). */
const BUDGET = TUNNEL_LIMITS.queue - TUNNEL_LIMITS.controlReserve;

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A one-page PDF of `size` bytes: a blue square, then comment lines in its content stream. */
function paddedPdf(size: number): Buffer {
  const draw = '0 0 1 rg 20 20 160 160 re f\n';
  const filler = `%${'x'.repeat(78)}\n`;
  const content = draw + filler.repeat(Math.ceil((size - 600) / filler.length));
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

describe.skipIf(!ENABLED)('原址产物经真实中转（D1、D3 之后）', () => {
  let h: HostedHarness;
  let api: Api;
  let issueId = '';
  let session: Session;
  const files = new Map<string, { ref: FileRef; bytes: Buffer }>();
  const fileUrl = (name: string) => filePath(issueId, files.get(name)!.ref.id);

  beforeAll(async () => {
    h = await HostedHarness.start();
    const started = await h.dispatcher({ agents: true });
    api = started.api;
    const run = h.tunnel.run;
    const project = await api.addProject(run.repo('artifacts'), HOSTED_DEVICE);
    // Every file is over 1 MiB, so each is kept as a path on the device and read from there. Only some
    // types are taken; random bytes go in as PDFs, which the hosted page offers as downloads above 10 MiB.
    const dir = join(project.path, 'tmp', 'artifacts');
    mkdirSync(dir, { recursive: true });
    const contents: Record<string, Buffer> = {
      'large.pdf': randomBytes(12 * MiB),
      'big.png': solidPng([30, 90, 200], 640, 0),
      'big.pdf': paddedPdf(2 * MiB),
      'doomed.pdf': randomBytes(40 * MiB),
    };
    for (const [name, bytes] of Object.entries(contents)) writeFileSync(join(dir, name), bytes);
    await configureReporter(api, `Immediately run {{cli}} report --development none --verification none --title "Transport fixtures" --conclusion "Artifacts ready" ${Object.keys(contents).map(name => `--artifact ${join(dir, name)}`).join(' ')}, then end. Do not do anything else.`);
    const { issue, startError } = await api.createIssue(project.id, {
      title: 'hosted artifacts',
      description: '这是联调，用 Bash 运行 echo ready，然后只回复一个字：好。不修改文件。',
      agent: 'claude',
      effort: 'low',
      initialKind: 'default', planMode: false,
      verificationMode: 'off',
      autoReview: false,
      start: true,
    });
    expect(startError).toBeNull();
    issueId = issue.id;
    const sessionId = issue.session!.id;
    expect((await api.waitForTurnEnd(sessionId, 0, 3 * MINUTE)).outcome).toBe('completed');

    const reported = await api.waitForSession(sessionId, 'Reporter applied transport artifacts', s => s.report?.status === 'reported' || s.report?.status === 'failed', 180_000);
    expect(reported.report).toMatchObject({ status: 'reported', error: null });
    const submissions = await api.submissions(issueId, 'artifacts');
    expect(submissions).toHaveLength(1);
    for (const ref of submissions[0]!.files) {
      expect(ref.stored, ref.name).toBe(false);
      files.set(ref.name, { ref, bytes: contents[ref.name]! });
    }
    expect([...files.keys()].sort()).toEqual(Object.keys(contents).sort());
    session = await h.enrol();
  }, 6 * MINUTE);

  afterAll(async () => {
    await h?.close();
  });

  it(
    '参考设备经真实中转全速下载 12 MiB 完整、哈希一致；Range 0-4128767、0-4128768 都完整，通道一直在',
    async () => {
      const device = await h.tunnel.device();
      device.cookies.set('vibench_session', session.value);
      const before = (await h.tunnel.relayAdmin('stats')) as { throttles?: number };
      const started = Date.now();
      const full = await device.request(fileUrl('large.pdf'), 'GET', undefined, [], { timeoutMs: MINUTE });
      const ms = Date.now() - started;
      expect(full.status).toBe(200);
      expect(full.body.length).toBe(12 * MiB);
      expect(sha256(full.body)).toBe(sha256(files.get('large.pdf')!.bytes));
      // Faster than the relay lets a pair go: it paused the source instead of closing the pair (D3).
      const after = (await h.tunnel.relayAdmin('stats')) as { throttles?: number };
      expect(after.throttles ?? 0).toBeGreaterThan(before.throttles ?? 0);
      expect(ms).toBeGreaterThan(2000);

      for (const last of [BUDGET - 1, BUDGET]) {
        const part = await device.request(fileUrl('large.pdf'), 'GET', undefined, [['range', `bytes=0-${last}`]], {
          timeoutMs: MINUTE,
        });
        expect(part.status, `bytes=0-${last}`).toBe(206);
        expect(part.body.length).toBe(last + 1);
        expect(sha256(part.body)).toBe(sha256(files.get('large.pdf')!.bytes.subarray(0, last + 1)));
      }
      expect(device.closed).toBe(false);
      expect((await device.request('/api/version')).status).toBe(200);
    },
    3 * MINUTE,
  );

  it(
    '托管页面：原址的图片预览读完整，PDF 只给下载，12 MiB 经 /__download/ 下载完整、哈希一致',
    async () => {
      const { page, errors } = await h.open({ session, path: `/v1/issues/${issueId}` });
      // The latest submission is also shown in 待你处理.
      const section = page.getByRole('region', { name: '产物', exact: true });
      const group = section.getByRole('region', { name: 'Transport fixtures', exact: true });
      const list = group.getByRole('list', { name: '产物', exact: true });
      await list.waitFor({ timeout: 30_000 });
      expect(await page.getByRole('region', { name: '验证记录', exact: true }).count()).toBe(0);

      await list.getByRole('button', { name: '放大查看 big.png' }).click();
      const image = page.getByRole('img', { name: 'big.png' }).last();
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), { timeout: 30_000 })
        .toBe(640);
      expect(await image.getAttribute('src')).toMatch(/^blob:/);
      await page.keyboard.press('Escape');

      // The hosted page offers a PDF only as a download (security review 11, T20): no viewer on this origin.
      const pdf = page.waitForEvent('download', { timeout: MINUTE });
      await list.getByRole('button', { name: '下载 big.pdf' }).click();
      const pdfSaved = join(h.tunnel.run.root, 'big.pdf');
      await (await pdf).saveAs(pdfSaved);
      expect(sha256(readFileSync(pdfSaved))).toBe(sha256(files.get('big.pdf')!.bytes));
      expect(await page.locator('iframe').count()).toBe(0);

      const devices = h.proxy.closes.filter((close) => close.role === 'device').length;
      const download = page.waitForEvent('download', { timeout: 2 * MINUTE });
      await list.getByRole('button', { name: '下载 large.pdf' }).click();
      const saved = join(h.tunnel.run.root, 'downloaded.bin');
      await (await download).saveAs(saved);
      expect(sha256(readFileSync(saved))).toBe(sha256(files.get('large.pdf')!.bytes));
      // Nothing on the device's side of the relay was closed for going too fast.
      expect(h.proxy.closes.filter((close) => close.role === 'device').length).toBe(devices);
      expect(errors.filter((error) => !/favicon/.test(error))).toEqual([]);
    },
    4 * MINUTE,
  );

  it(
    '源文件在下载途中消失：只有这个流以 internal_error 结束，Server 记下 tunnel stream failed，通道照常',
    async () => {
      const device = await h.tunnel.device();
      device.cookies.set('vibench_session', session.value);
      const { ref } = files.get('doomed.pdf')!;
      let removed = false;
      const failed = device
        .request(fileUrl('doomed.pdf'), 'GET', undefined, [], {
          timeoutMs: MINUTE,
          onProgress: (received) => {
            if (removed || received < MiB) return;
            removed = true;
            rmSync(ref.path!);
          },
        })
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      const error = await failed;
      expect(removed).toBe(true);
      expect(error).toBeInstanceOf(TransportError);
      expect((error as TransportError).code).toBe('internal_error');
      await waitFor(
        'the stream failure in the Server log',
        () => h.tunnel.server.child.output().includes('tunnel stream failed'),
        {
          timeoutMs: 5000,
          everyMs: 100,
        },
      );
      const line = h.tunnel.server.child
        .output()
        .split('\n')
        .find((entry) => entry.includes('tunnel stream failed'))!;
      // Fixed codes only: which frame was next, and why (the device read failing is source_error).
    expect(JSON.parse(line)).toMatchObject({ level: 'warn', reason: 'source_error', frame: 'body' });
      expect(device.closed).toBe(false);
      expect((await device.request('/api/version')).status).toBe(200);
    },
    3 * MINUTE,
  );
});
