import { describe, expect, it } from '@vibench/test-kit';
import { getIssue, startSession, startTestServer } from './support/harness.ts';
import { openStream } from './support/stream.ts';
import { sleep } from './support/wait.ts';
import { byEngine } from './support/differences.ts';

// The web keeps the newest copy of a session it has seen. HTTP responses and pushes travel on
// different connections, so it needs updatedAt to tell which copy is newer.

describe('会话的更新时间', () => {
  it('Issue 里的会话和会话接口都带 updatedAt，两者一致', async () => {
    const server = await startTestServer();
    const { issue, sessionId } = await startSession(server);

    const inIssue = (await getIssue(server, issue.id)).run.session;
    const { body } = await server.api.get(`/api/sessions/${sessionId}`);

    expect(inIssue.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(body.session.updatedAt).toBe(inIssue.updatedAt);
  });

  it('会话变化时推送，推送里的 updatedAt 比之前的新', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(server);
    const before = (await getIssue(server, issue.id)).run.session.updatedAt;
    const stream = await openStream(server);

    dispatcher.emit('event.session.message.result', { sessionId, seq: 2 });

    const pushed = await stream.waitForEvent('session.updated', (event) => event.session.busy === false);
    expect(pushed.session.updatedAt > before).toBe(true);
    await stream.close();
  });

  it('同一毫秒里连续变化时，updatedAt 仍然一次比一次新', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server);
    server.clock.freeze();

    dispatcher.emit('event.session.message.result', { sessionId, seq: 2 });
    await dispatcher.waitForAck(sessionId, 2);
    await server.api.post(`/api/sessions/${sessionId}/messages`, { text: '继续' });
    dispatcher.emit('event.session.message.result', { sessionId, seq: 3 });
    await dispatcher.waitForAck(sessionId, 3);
    await stream.waitForEvent('session.updated', (event) => event.session.lastSeq === 3);

    const pushed = stream.events.filter((event) => event.type === 'session.updated').map((event) => event.session);
    // These turns have no tools, so Reporter adds no intermediate session updates.
    // On the device engine the message is pushed once as pending before the device takes it (pending-input-pushed).
    expect(pushed.map((session) => session.busy)).toEqual(
      byEngine('pending-input-pushed', { legacy: [false, true, false], device: [false, false, true, false] }),
    );
    const times = pushed.map((session) => session.updatedAt);
    expect(times).toEqual([...new Set(times)].sort());
    const { body } = await server.api.get(`/api/sessions/${sessionId}`);
    expect(body.session.updatedAt >= times.at(-1)).toBe(true);
    await stream.close();
  });

  it('只有事件序号变化的事件不推送会话', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    const stream = await openStream(server);

    dispatcher.emitMessage(sessionId, { type: 'system', subtype: 'init', session_id: 'x' });
    dispatcher.emit('event.session.message.assistant', { sessionId });
    await dispatcher.waitForAck(sessionId, 3);
    await sleep(50);

    expect(stream.events.filter((event) => event.type === 'session.updated')).toEqual([]);
    await stream.close();
  });
});
