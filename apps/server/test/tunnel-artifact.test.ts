import { appliedReport, turnEnded } from './support/applied-report.ts';
import type { VerificationSubmission } from '@vibench/http';
import { submissionsOf } from '../src/domain/issue-sessions/submissions.ts';
const latestVerification = (db: Parameters<typeof submissionsOf>[0], issueId: string) =>
  submissionsOf(db, issueId).filter((each): each is VerificationSubmission => each.kind === 'verification').at(-1)!;
import { eq } from 'drizzle-orm';
import { sessions } from '../src/db/schema.ts';
// D1: an artifact still on the device is read in 4 MiB Dispatcher chunks; through a device channel
// it must arrive whole, whatever its size, without breaking the channel's queue budget.
import { createHash } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { encodeFrame, TUNNEL_LIMITS, type TunnelMetadata } from '@vibench/connection/tunnel';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { HttpTunnel } from '../src/relay/http-tunnel.ts';
import { agentEnvOf, startSession, type TestServer } from './support/harness.ts';
import { tokenOf } from './support/host.ts';
import { hostedServer } from './support/passkeys.ts';
import { SoftAuthenticator } from './support/soft-authenticator.ts';
import { TunnelClient } from './support/tunnel-client.ts';
import { crdEntries, crdReplyFiles } from '@vibench/coordinator';
import type { CoordinatorMessageResponseVNext } from '@vibench/http';
import { coordinatorProject } from './support/coordinator.ts';

const MiB = 1024 * 1024;
const origin = 'https://i.vibench.dev';

async function deviceArtifact(size: number) {
  const server = await hostedServer({ webOrigin: origin });
  const run = await startSession(server, { verificationMode: 'off' as const, planMode: false });
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 4096) bytes[i] = (i / 4096) % 251;
  bytes[size - 1] = 0xab;
  const path = '/tmp/big.png';
  run.dispatcher.files.set(path, { bytes, modifiedAt: '2026-10-29T00:00:00.000Z' });
  const entry = (file: string, data: Uint8Array) => ({
    path: file,
    name: file.split('/').at(-1)!,
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
    modifiedAt: '2026-10-29T00:00:00.000Z',
  });
  const report = new TextEncoder().encode('# Checked');
  server.runtime.db.update(sessions).set({ cwd: '/tmp' }).where(eq(sessions.id, run.sessionId)).run();
  await turnEnded(server, run.sessionId, run.dispatcher);
  appliedReport(server, run.sessionId, { development: 'done', verification: 'done', verdict: 'pass', conclusion: 'Checked', report: { ...entry('/tmp/report.md', report), bytes: Buffer.from(report) }, evidence: [{ ...entry(path, bytes), bytes: null }] });
  const file = latestVerification(server.runtime.db, run.issue.id).files[0]!;
  expect(file.stored).toBe(false);
  return { server, bytes, url: `/api/issues/${run.issue.id}/files/${file.id}` };
}

async function enrol(server: TestServer): Promise<TunnelClient> {
  const token = tokenOf((await server.api.post('/api/passkey-links')).body.url);
  const device = new TunnelClient(server);
  const authenticator = new SoftAuthenticator();
  const options = await device.json('POST', '/api/auth/passkey/register/options', { token });
  const registered = await device.json('POST', '/api/auth/passkey/register', {
    token,
    name: 'phone',
    response: authenticator.register(options.body),
  });
  expect(registered.status).toBe(200);
  return device;
}

/**
 * The real app behind an HttpTunnel whose send() behaves like the channel's queue: every frame
 * holds its bytes in the shared budget until the socket has taken it (the next macrotask).
 */
async function throughTunnel(server: TestServer, device: TunnelClient, path: string, headers: [string, string][] = []) {
  const frames: { metadata: TunnelMetadata; body?: Uint8Array }[] = [];
  let closed = 0;
  const tunnel = new HttpTunnel({
    versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: 1, build: 'test' },
    dispatch: server.runtime.tunnel.dispatch,
    context: device.auth,
    budget: device.budget,
    send: (metadata, body) => {
      const control = metadata.kind !== 'response' && metadata.kind !== 'body' && metadata.kind !== 'end';
      const size = encodeFrame(metadata, body).byteLength;
      device.budget.reserve(size, control);
      frames.push({ metadata, body: body?.slice() });
      setImmediate(() => {
        device.budget.release(size);
        tunnel.resume();
      });
    },
    close: () => {
      closed++;
    },
  });
  const cookie = [...device.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  tunnel.receive({
    kind: 'request',
    id: 1,
    method: 'GET',
    path,
    headers: [['cookie', cookie], ...headers],
    apiVersion: API_VERSION,
    tunnelVersion: TUNNEL_VERSION,
  });
  tunnel.receive({ kind: 'end', id: 1, direction: 'request' });
  let granted = 0;
  for (let round = 0; round < 5000; round++) {
    const consumed = frames.reduce((sum, frame) => sum + (frame.body?.length ?? 0), 0);
    if (closed || frames.some((frame) => frame.metadata.kind === 'error' || frame.metadata.kind === 'end')) {
      tunnel.close();
      return {
        closed,
        frames,
        status: (frames.find((frame) => frame.metadata.kind === 'response')?.metadata as { status?: number })?.status,
        kinds: [...new Set(frames.map((frame) => frame.metadata.kind))],
        bytes: Buffer.concat(frames.flatMap((frame) => (frame.body ? [frame.body] : []))),
      };
    }
    if (granted - consumed <= TUNNEL_LIMITS.credit / 2) {
      tunnel.receive({
        kind: 'credit',
        id: 1,
        direction: 'response',
        bytes: TUNNEL_LIMITS.credit - (granted - consumed),
      });
      granted = consumed + TUNNEL_LIMITS.credit;
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  tunnel.close();
  throw new Error('download did not finish');
}

describe('device artifacts through a device channel (D1)', () => {
  it('a 9 MiB file still on the device downloads whole, read in 4 MiB Dispatcher chunks', async () => {
    const { server, bytes, url } = await deviceArtifact(9 * MiB + 3);
    const device = await enrol(server);
    const result = await throughTunnel(server, device, url);
    expect(result.closed).toBe(0);
    expect(result.status).toBe(200);
    expect(result.kinds).toEqual(['response', 'body', 'end']);
    expect(result.bytes.length).toBe(bytes.length);
    expect(Buffer.compare(result.bytes, Buffer.from(bytes))).toBe(0);
    expect(device.budget.bytes).toBe(0);
  });

  const budget = TUNNEL_LIMITS.queue - TUNNEL_LIMITS.controlReserve;
  for (const last of [budget - 1, budget, 5 * MiB]) {
    it(`Range bytes=0-${last} arrives whole`, async () => {
      const { server, bytes, url } = await deviceArtifact(6 * MiB);
      const device = await enrol(server);
      const result = await throughTunnel(server, device, url, [['range', `bytes=0-${last}`]]);
      expect(result.closed).toBe(0);
      expect(result.status).toBe(206);
      expect(result.bytes.length).toBe(last + 1);
      expect(Buffer.compare(result.bytes, Buffer.from(bytes.subarray(0, last + 1)))).toBe(0);
    });
  }
});

it('验证报告快照经设备隧道读取，字节与原文一致', async () => {
  const server = await hostedServer({ webOrigin: origin });
  const run = await startSession(server, { verificationMode: 'off' as const, planMode: false });
  const content = '# 验证方案\n按 plan 检查；保留原文。\n';
  server.runtime.db.update(sessions).set({ cwd: '/tmp' }).where(eq(sessions.id, run.sessionId)).run();
  const bytes = Buffer.from(content);
  await turnEnded(server, run.sessionId, run.dispatcher);
  appliedReport(server, run.sessionId, { development: 'done', verification: 'done', verdict: 'pass', conclusion: '检查完成', report: { path: '/tmp/checks.md', name: 'checks.md', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null, bytes } });
  const { id } = latestVerification(server.runtime.db, run.issue.id).report!;
  const device = await enrol(server);
  const result = await throughTunnel(server, device, '/api/issues/' + run.issue.id + '/files/' + id);
  expect(result.status).toBe(200);
  expect(result.bytes.toString('utf8')).toBe(content);
  expect(result.closed).toBe(0);
});

// The hosted page reads a Coordinator's stored file and the file a reply names through the device
// channel: the versions come from the frame, and a path that also carries them in its query (as the
// Web's coordinatorFileUrl writes it) is read the same; a query that disagrees is refused (API 92).
it('Coordinator 的附件和回复里提到的文件经设备隧道读取，path 里带一致的版本 query 也照常', async () => {
  const server = await hostedServer({ webOrigin: origin });
  const { dispatcher, host, project, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  const uploaded = await fetch(`${server.url}/api/attachments?name=notes.md`, {
    method: 'POST',
    headers: { ...server.api.headers(), 'content-type': 'application/octet-stream' },
    body: Buffer.from('# notes'),
  });
  const upload = ((await uploaded.json()) as { upload: { id: string } }).upload.id;
  const said = await server.api.post<CoordinatorMessageResponseVNext>(`/api/coordinators/${id}/messages`, {
    text: '看这个',
    attachments: [upload],
  });
  expect(said.status).toBe(201);
  const fileId = said.body.entry.attachments![0]!.fileId;
  const at = '2026-12-08T00:00:00.000Z';
  server.runtime.db
    .insert(crdEntries)
    .values({ coordinatorId: id, seq: 900, at, kind: 'worker.turn_end', from: 'builder', to: null, expects: 'info', links: [], content: { reply: 'see /work/report.html' }, sessionId: null, turn: 1, filesCheckedAt: at })
    .run();
  server.runtime.db.insert(crdReplyFiles).values({ coordinatorId: id, n: 1, entry: 900, path: '/work/report.html', artifact: null }).run();
  dispatcher.files.set('/work/report.html', { bytes: Buffer.from('<p>now</p>'), modifiedAt: at });

  const device = await enrol(server);
  const query = `apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`;
  for (const [path, body] of [
    [`/api/coordinators/${id}/files/${fileId}`, '# notes'],
    [`/api/coordinators/${id}/files/${fileId}?${query}`, '# notes'],
    [`/api/coordinators/${id}/reply-files/1`, '<p>now</p>'],
    [`/api/coordinators/${id}/reply-files/1?${query}`, '<p>now</p>'],
  ] as const) {
    const result = await throughTunnel(server, device, path);
    expect([path, result.status, result.bytes.toString('utf8')]).toEqual([path, 200, body]);
  }
  const conflicting = await device.request('GET', `/api/coordinators/${id}/files/${fileId}?apiVersion=${API_VERSION + 1}&tunnelVersion=${TUNNEL_VERSION}`);
  expect(conflicting.status).toBe(400);
});
