import { API_VERSION } from '@vibench/connection/version';
import { expect, it, vi } from '@vibench/test-kit';
import type { HerdrStateMessage, Hello } from '@vibench/protocol';
import { startTestServer, waitFor, type TestServer } from './support/harness.ts';
import { loadFixture } from './support/fixtures.ts';
import { hostedServer, registerDevice } from './support/passkeys.ts';
const deviceId = loadFixture<Hello>('hello').dispatcher.id;
const status = { state: 'connected', serverVersion: '0.9.5', binaryVersion: '0.9.6' } as const;
const snapshot = (agents = true): HerdrStateMessage => ({ kind: 'herdr.state', status, workspaces: [], tabs: [], agents: agents ? [{ paneId: 'p', workspaceId: 'w', tabId: 't', agent: 'claude', status: 'working', size: { cols: 120, rows: 40 } }] : [] });
const path = `/api/herdr/terminal/stream?device=${deviceId}&pane=p&cols=62&rows=20`;
async function setup(s?: TestServer) {
  s ??= await startTestServer(); const dispatcher = await s.connectDispatcher({ hello: { herdr: status } });
  dispatcher.emitHerdr(snapshot()); await waitFor(() => s.runtime.herdr.agent(deviceId, 'p'), 'snapshot');
  return { s, dispatcher };
}
async function open(s: TestServer) {
  const abort = new AbortController();
  const response = await fetch(s.url + path, { headers: s.api.headers(), signal: abort.signal });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  const ready = JSON.parse(new TextDecoder().decode((await reader.read()).value).split('data: ')[1]!.split('\n\n')[0]!);
  expect(ready).toMatchObject({ type: 'ready', viewerId: expect.any(String), versions: { apiVersion: API_VERSION } });
  return { abort, ready, reader };
}
it('终端路由需登录和版本，ready 首先送达；input/mouse/size/takeover/DELETE 与契约一致', async () => {
  const { s, dispatcher } = await setup();
  expect((await s.anonymous().get(path)).status).toBe(401);
  expect((await fetch(s.url + path, { headers: { cookie: s.api.cookie! } })).status).toBe(428);
  const a = await open(s); const id = a.ready.viewerId;
  await dispatcher.waitForCommand('herdr.terminal.open');
  await waitFor(() => s.runtime.herdrTerminals.watched(deviceId, 'p'), 'live');
  expect((await s.api.post(`/api/herdr/terminal/${id}/input`, { text: ' 原文\n中文 ', submit: true })).status).toBe(204);
  const write = await dispatcher.waitForCommand('herdr.terminal.write');
  expect(write.payload.inputs).toEqual([{ type: 'input', text: ' 原文\n中文 ' }, { type: 'input', text: '\r' }]);
  expect((await s.api.post(`/api/herdr/terminal/${id}/mouse`, { action: 'down', button: 'left', column: 0, row: 1 })).status).toBe(204);
  expect((await s.api.post(`/api/herdr/terminal/${id}/size`, { cols: 80, rows: 25 })).status).toBe(204);
  expect((await s.api.post(`/api/herdr/terminal/${id}/takeover`, {})).status).toBe(204);
  for (const [route, body] of [['input', { text: 1 }], ['size', { cols: 0, rows: 20 }], ['mouse', { action: 'down', button: 'left', column: -1, row: 0 }], ['takeover', { extra: true }]] as const)
    expect((await s.api.post(`/api/herdr/terminal/${id}/${route}`, body)).status).toBe(400);
  expect((await s.api.delete(`/api/herdr/terminal/${id}`)).status).toBe(204);
  await dispatcher.waitForCommand('herdr.terminal.close'); a.abort.abort();
});
it('滚动经过 viewer 校验，按方向和零起始坐标一次下发多个单行操作', async () => {
  const { s, dispatcher } = await setup();
  const a = await open(s);
  const control = await dispatcher.waitForCommand('herdr.terminal.open');
  await waitFor(() => s.runtime.herdrTerminals.watched(deviceId, 'p'), 'live');
  const viewer = `/api/herdr/terminal/${a.ready.viewerId}`;
  const route = `${viewer}/scroll`;
  const body = { direction: 'up', steps: 3, column: 0, row: 4 };
  expect((await s.anonymous().post(route, body)).status).toBe(401);
  const other = s.anonymous();
  await other.login();
  expect((await other.post(route, body)).status).toBe(404);
  for (const bad of [
    { steps: 0 },
    { steps: -1 },
    { steps: 1.5 },
    { steps: 1025 },
    { direction: 'left' },
    { column: -1 },
    { row: 0.5 },
  ])
    expect((await s.api.post(route, { ...body, ...bad })).status).toBe(400);
  expect(dispatcher.commandsNamed('herdr.terminal.write')).toHaveLength(0);

  expect((await s.api.post(route, body)).status).toBe(204);
  expect((await s.api.post(route, { ...body, direction: 'down', steps: 1 })).status).toBe(204);
  const writes = dispatcher.commandsNamed('herdr.terminal.write');
  expect(writes.map((write) => write.payload)).toEqual([
    {
      streamId: control.payload.streamId,
      inputs: Array(3).fill({ type: 'scroll', direction: 'up', lines: 1, column: 0, row: 4 }),
    },
    {
      streamId: control.payload.streamId,
      inputs: [{ type: 'scroll', direction: 'down', lines: 1, column: 0, row: 4 }],
    },
  ]);

  dispatcher.send({
    kind: 'herdr.terminal.closed',
    streamId: control.payload.streamId,
    reason: 'terminal attach taken over',
  });
  await waitFor(() => !s.runtime.herdrTerminals.watched(deviceId, 'p'), 'taken over');
  expect((await s.api.post(route, body)).status).toBe(409);
  expect((await s.api.delete(viewer)).status).toBe(204);
  expect((await s.api.post(route, body)).status).toBe(404);
  expect(dispatcher.commandsNamed('herdr.terminal.write')).toHaveLength(2);
  a.abort.abort();
});
it('网关 frame/closed 设备级转发不 ack；Agent 移除立即 close，输入 410；同登录以外操作 404', async () => {
  const { s, dispatcher } = await setup(); const a = await open(s); const id = a.ready.viewerId;
  const control = await dispatcher.waitForCommand('herdr.terminal.open'); await waitFor(() => s.runtime.herdrTerminals.watched(deviceId, 'p'), 'live');
  const other = s.anonymous(); await other.login();
  expect((await other.post(`/api/herdr/terminal/${id}/input`, { text: 'x' })).status).toBe(404);
  dispatcher.send({ kind: 'herdr.terminal.frame', streamId: control.payload.streamId, seq: 1, full: true, width: 62, height: 20, encoding: 'ansi', bytes: 'YWJj' });
  let found = false;
  for (let n = 0; n < 5 && !found; n++) found = new TextDecoder().decode((await a.reader.read()).value).includes('"frame"');
  expect(found).toBe(true);
  dispatcher.send({ kind: 'herdr.terminal.closed', streamId: control.payload.streamId, reason: 'terminal attach taken over' });
  await waitFor(async () => (await s.api.post(`/api/herdr/terminal/${id}/input`, { text: 'x' })).status === 409, 'taken over');
  expect((await s.api.post(`/api/herdr/terminal/${id}/takeover`, {})).status).toBe(204);
  dispatcher.emitHerdr(snapshot(false)); await dispatcher.waitForCommand('herdr.terminal.close');
  expect((await s.api.post(`/api/herdr/terminal/${id}/input`, { text: 'x' })).status).toBe(410);
  a.abort.abort();
});
it('登录撤销立即关闭终端 SSE；隧道回放 + 帧在 1 MiB 内，终端只占独立 1 MiB 预算，取消归还', async () => {
  const { s, dispatcher } = await setup(await hostedServer()); const { device } = await registerDevice(s);
  const response = await device.request('GET', path); const reader = response.body!.getReader();
  const ready = JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6).trim());
  expect(ready.type).toBe('ready'); expect(device.budget.bytes).toBe(1024 * 1024);
  const control = await dispatcher.waitForCommand('herdr.terminal.open');
  s.runtime.herdrTerminals.frame(deviceId, { kind: 'herdr.terminal.frame', streamId: control.payload.streamId, seq: 1, full: true, width: 62, height: 20, encoding: 'ansi', bytes: 'A'.repeat(500 * 1024) });
  const second = await device.request('GET', path); const secondReader = second.body!.getReader();
  const replay = new TextDecoder().decode((await secondReader.read()).value);
  expect(replay.length).toBeGreaterThan(500 * 1024); expect(replay.length).toBeLessThan(512 * 1024 + 2048);
  s.runtime.herdrTerminals.frame(deviceId, { kind: 'herdr.terminal.frame', streamId: control.payload.streamId, seq: 2, full: false, width: 62, height: 20, encoding: 'ansi', bytes: 'A'.repeat(10 * 1024) });
  expect(new TextDecoder().decode((await secondReader.read()).value)).toContain('"type":"frame"');
  expect(device.budget.bytes).toBe(2 * 1024 * 1024); expect(device.budget.peak).toBeLessThan(4 * 1024 * 1024);
  const passkeys = (await s.api.get('/api/passkeys')).body.passkeys;
  expect((await s.api.delete(`/api/passkeys/${passkeys[0].id}`)).status).toBe(204);
  await expect(reader.read()).rejects.toThrow('stream_closed'); await expect(secondReader.read()).rejects.toThrow('stream_closed');
  expect(device.budget.bytes).toBe(0);
});
it('watched 抑制 blocked 通知，释放后再进入 blocked 恢复通知；设备断线后新快照自动恢复', async () => {
  const { s, dispatcher } = await setup(); const notify = vi.spyOn(s.runtime.push, 'notifyHerdr'); const a = await open(s);
  await waitFor(() => s.runtime.herdrTerminals.watched(deviceId, 'p'), 'live');
  const blocked = snapshot(); blocked.agents[0]!.status = 'blocked'; dispatcher.emitHerdr(blocked);
  await waitFor(() => s.runtime.herdr.agent(deviceId, 'p')?.status === 'blocked', 'blocked'); expect(notify).not.toHaveBeenCalled();
  await dispatcher.close(); await waitFor(() => !s.runtime.gateway.isOnline(deviceId), 'offline');
  const replacement = await s.connectDispatcher({ hello: { herdr: status } });
  expect(replacement.commandsNamed('herdr.terminal.open')).toHaveLength(0);
  replacement.emitHerdr(blocked); await replacement.waitForCommand('herdr.terminal.open');
  await s.api.delete(`/api/herdr/terminal/${a.ready.viewerId}`);
  replacement.emitHerdr(snapshot()); replacement.emitHerdr(blocked); await waitFor(() => notify.mock.calls.length === 1, 'notification'); a.abort.abort();
});
