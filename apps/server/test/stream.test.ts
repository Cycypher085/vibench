import { startedBy } from './support/engine.ts';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { describe, expect, it } from '@vibench/test-kit';
import { type ApiClient, createIssue, createProject, startSession, startTestServer } from './support/harness.ts';
import { openStream, type StreamClient } from './support/stream.ts';
import { sleep, waitFor } from './support/wait.ts';

describe('推送通道', () => {
  it('Issue 和会话的状态变化推给 Web', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    const project = await createProject(server);
    const stream = await openStream(server);

    const issue = await startedBy(server, createIssue(server, project.id, { start: true }));

    const issueUpdate = await stream.waitForEvent('issue.updated', (event) => event.issue.run.status === 'running');
    expect(issueUpdate.issue.id).toBe(issue.id);
    const sessionUpdate = await stream.waitForEvent('session.updated', (event) => event.session.status === 'running');
    expect(sessionUpdate.session).toMatchObject({ id: issue.run.session.id, issueId: issue.id });
    await stream.close();
  });

  it('订阅的会话有新内容时推给 Web，内容与读取接口返回的一致', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server, `?sessionId=${sessionId}`);

    dispatcher.emit('event.session.message.assistant', { sessionId });

    const created = await stream.waitForEvent('session.item.created', (event) => event.item.kind === 'tool_call');
    const { body } = await server.api.get(`/api/sessions/${sessionId}/items`);
    expect(created.sessionId).toBe(sessionId);
    expect(body.items).toContainEqual(created.item);
    await stream.close();
  });

  it('工具结果到达时，推送对应工具调用的更新', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server, `?sessionId=${sessionId}`);
    dispatcher.emit('event.session.message.assistant', { sessionId });

    dispatcher.emitMessage(sessionId, {
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'ok' }] },
    });

    const updated = await stream.waitForEvent('session.item.updated');
    expect(updated.item).toMatchObject({ kind: 'tool_call', toolUseId: 'toolu_01', state: 'done' });
    await stream.close();
  });

  it('没有订阅的会话的内容不推送，状态变化照常推送', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server);

    dispatcher.emit('event.session.message.assistant', { sessionId });
    dispatcher.emit('event.session.ended.stopped', { sessionId });

    // Its process gone: the change of status is pushed (what it reads as is each engine's own).
    await stream.waitForEvent('session.updated', (event) => event.session.status !== 'running');
    expect(stream.events.filter((event) => event.type.startsWith('session.item'))).toEqual([]);
    await stream.close();
  });

  it('Dispatcher 上线和离线推给 Web', async () => {
    const server = await startTestServer();
    const stream = await openStream(server);

    const dispatcher = await server.connectDispatcher();
    await stream.waitForEvent('device.updated', (event) => event.device.online === true);
    await dispatcher.close();

    const offline = await stream.waitForEvent('device.updated', (event) => event.device.online === false);
    expect(offline.device.id).toBe('dsp_macmini');
    await stream.close();
  });

  it('没有别的消息时，定期发一条 ping，让页面知道连接还活着', async () => {
    const server = await startTestServer({ streamPingMs: 30 });
    const stream = await openStream(server);

    await stream.waitForEvent('ping');
    await sleep(100);

    expect(stream.events.filter((event) => event.type === 'ping').length).toBeGreaterThanOrEqual(2);
    expect(stream.events[0]).toMatchObject({ type: 'ready', versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, build: 'dev' } });
    await stream.close();
  });

  it('客户端断开后不再占用订阅', async () => {
    const server = await startTestServer();
    const baseline = server.runtime.bus.subscriberCount();
    const stream = await openStream(server);
    expect(server.runtime.bus.subscriberCount()).toBe(baseline + 1);

    await stream.close();
    await sleep(50);

    expect(server.runtime.bus.subscriberCount()).toBe(baseline);
  });
});

describe('不重连换订阅', () => {
  const itemEvents = (stream: StreamClient) => stream.events.filter((event) => event.type.startsWith('session.item.'));
  const resubscribe = (client: ApiClient, streamId: string, sessionIds: unknown) =>
    client.put(`/api/stream/${streamId}/sessions`, { sessionIds });

  it('ready 带这条连接自己的 streamId', async () => {
    const server = await startTestServer();
    const first = await openStream(server);
    const second = await openStream(server);

    expect(first.events[0].streamId).toEqual(expect.any(String));
    expect(second.events[0].streamId).not.toBe(first.events[0].streamId);
    await first.close();
    await second.close();
  });

  it('换订阅后新会话的条目收得到，退订的收不到，连接没有重开', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const baseline = server.runtime.bus.subscriberCount();
    const stream = await openStream(server, '?sessionId=ses_other');
    const { streamId } = stream.events[0];

    const added = await resubscribe(server.api, streamId, ['ses_other', sessionId, sessionId]);
    expect(added).toMatchObject({ status: 200, body: { sessionIds: ['ses_other', sessionId] } });
    dispatcher.emit('event.session.message.assistant', { sessionId });
    await stream.waitForEvent('session.item.created', (event) => event.item.kind === 'tool_call');

    const removed = await resubscribe(server.api, streamId, ['ses_other']);
    expect(removed).toMatchObject({ status: 200, body: { sessionIds: ['ses_other'] } });
    const received = itemEvents(stream).length;
    dispatcher.emitMessage(sessionId, {
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'ok' }] },
    });
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    await stream.waitForEvent('session.updated', (event) => event.session.status !== 'running');

    expect(itemEvents(stream)).toHaveLength(received);
    expect(stream.events.filter((event) => event.type === 'ready')).toHaveLength(1);
    expect(server.runtime.bus.subscriberCount()).toBe(baseline + 1);
    await stream.close();
  });

  it('别的登录拿这个 streamId 得 404，原来的订阅不变', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server, `?sessionId=${sessionId}`);
    const { streamId } = stream.events[0];
    const other = server.anonymous();

    expect((await resubscribe(other, streamId, [])).status).toBe(401);
    await other.login();
    const refused = await resubscribe(other, streamId, []);

    expect(refused).toMatchObject({ status: 404, body: { error: { code: 'stream_not_found' } } });
    dispatcher.emit('event.session.message.assistant', { sessionId });
    await stream.waitForEvent('session.item.created', (event) => event.item.kind === 'tool_call');
    await stream.close();
  });

  it('连接关了或 streamId 不认识得 404', async () => {
    const server = await startTestServer();
    const baseline = server.runtime.bus.subscriberCount();
    const stream = await openStream(server);
    const { streamId } = stream.events[0];
    expect((await resubscribe(server.api, streamId, [])).status).toBe(200);

    await stream.close();
    await waitFor(() => server.runtime.bus.subscriberCount() === baseline, 'stream disposed');

    for (const id of [streamId, 'unknown']) {
      expect(await resubscribe(server.api, id, [])).toMatchObject({
        status: 404,
        body: { error: { code: 'stream_not_found' } },
      });
    }
  });

  it('超过 32 条或正文不合格式得 400，订阅不变', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server, `?sessionId=${sessionId}`);
    const { streamId } = stream.events[0];
    const many = (count: number) => Array.from({ length: count }, (_, index) => `ses_${index}`);

    for (const sessionIds of [many(33), 'ses_a', [1], [''], undefined]) {
      expect(await resubscribe(server.api, streamId, sessionIds)).toMatchObject({
        status: 400,
        body: { error: { code: 'invalid_request' } },
      });
    }
    const extra = await server.api.put(`/api/stream/${streamId}/sessions`, { sessionIds: [], more: true });
    expect(extra.status).toBe(400);
    dispatcher.emit('event.session.message.assistant', { sessionId });
    await stream.waitForEvent('session.item.created', (event) => event.item.kind === 'tool_call');
    expect((await resubscribe(server.api, streamId, many(32))).status).toBe(200);
    await stream.close();
  });

  it('建立连接时地址里带超过 32 条会话同样得 400', async () => {
    const server = await startTestServer();
    const query = (count: number) => Array.from({ length: count }, (_, index) => `sessionId=ses_${index}`).join('&');
    const status = async (count: number) => {
      const abort = new AbortController();
      const response = await fetch(`${server.url}/api/stream?${query(count)}`, {
        headers: server.api.headers(),
        signal: abort.signal,
      });
      abort.abort();
      return response.status;
    };

    expect(await status(32)).toBe(200);
    expect(await status(33)).toBe(400);
  });
});
