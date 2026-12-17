import { describe, expect, it } from '@vibench/test-kit';
import { InFlight, type InFlightKey } from '../src/domain/issue-sessions/in-flight.ts';

const start: InFlightKey = { kind: 'start', issueId: 'iss_1' };
const answer: InFlightKey = { kind: 'answer', sessionId: 'ses_1', requestId: 'req_1' };
const version: InFlightKey = { kind: 'version', versionId: 'iiv_1' };

describe('进行中的命令', () => {
  it('同一个键同时只有一个：第二个按键的种类拒绝，与对外的错误码相同', async () => {
    const inFlight = new InFlight();
    const released = Promise.withResolvers<void>();
    const running: Promise<void>[] = [];
    for (const [key, code] of [
      [start, 'issue_not_startable'],
      [answer, 'request_not_pending'],
      [version, 'version_not_pending'],
    ] as const) {
      running.push(inFlight.run(key, () => released.promise));
      await expect(inFlight.run(key, async () => {})).rejects.toMatchObject({ status: 409, code });
      expect(() => inFlight.requireFree(key)).toThrow(expect.objectContaining({ code }));
    }
    released.resolve();
    await Promise.all(running);
  });

  it('结束后释放，出错结束也释放', async () => {
    const inFlight = new InFlight();
    await inFlight.run(answer, async () => {});
    await expect(inFlight.run(answer, async () => Promise.reject(new Error('dispatcher said no')))).rejects.toThrow(
      'dispatcher said no',
    );
    expect(() => inFlight.requireFree(answer)).not.toThrow();
    expect(() => inFlight.requireNoAnswerIn('ses_1')).not.toThrow();
  });

  it('只有权限决定挡住同一会话的输入', async () => {
    const inFlight = new InFlight();
    const released = Promise.withResolvers<void>();
    const running = [start, version, answer].map((key) => inFlight.run(key, () => released.promise));

    expect(() => inFlight.requireNoAnswerIn('ses_1')).not.toThrow();
    running.push(inFlight.run({ kind: 'permission', sessionId: 'ses_1', requestId: 'req_p' }, () => released.promise));
    expect(() => inFlight.requireNoAnswerIn('ses_1')).toThrow(
      expect.objectContaining({ status: 409, code: 'answer_submitting', message: '正在提交对提问的回答，请稍后再试' }),
    );
    expect(() => inFlight.requireNoAnswerIn('ses_10')).not.toThrow();
    expect(() => inFlight.requireNoAnswerIn('ses_')).not.toThrow();
    expect(() => inFlight.requireFree({ kind: 'answer', sessionId: 'ses_1', requestId: 'req_2' })).not.toThrow();

    released.resolve();
    await Promise.all(running);
    expect(() => inFlight.requireNoAnswerIn('ses_1')).not.toThrow();
  });
});
