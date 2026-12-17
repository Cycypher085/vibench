import { describe, expect, it } from 'bun:test';
import { eventSchema, type SessionEvent } from '@vibench/sessions';
import { EventLog } from '../src/event-log.ts';

const A = 'ses_a';
const B = 'ses_b';

function message(text: string) {
  return { message: { type: 'assistant', text } };
}

function onlineLog(now?: () => Date) {
  const log = new EventLog(now);
  const sent: SessionEvent[] = [];
  log.online((event) => sent.push(event));
  return { log, sent };
}

describe('seq 的分配', () => {
  it('每个会话的 seq 从 1 开始逐条加 1', () => {
    const { log } = onlineLog();
    log.begin(A);
    const seqs = [1, 2, 3].map((n) => log.append(A, 'session.message', message(`m${n}`)).seq);
    expect(seqs).toEqual([1, 2, 3]);
  });

  it('不同会话的 seq 各自计数', () => {
    const { log } = onlineLog();
    log.begin(A);
    log.begin(B);
    log.append(A, 'session.message', message('a1'));
    log.append(A, 'session.message', message('a2'));
    expect(log.append(B, 'session.message', message('b1')).seq).toBe(1);
  });

  it('恢复会话时从调用方给的 firstSeq 开始编号', () => {
    const { log } = onlineLog();
    log.begin(A, 43);
    expect(log.append(A, 'session.message', message('m')).seq).toBe(43);
  });

  it('恢复会话时如果自己记得的序号更大，以自己的为准', () => {
    const { log } = onlineLog();
    log.begin(A);
    for (let i = 0; i < 5; i++) log.append(A, 'session.message', message(`m${i}`));
    log.append(A, 'session.ended', { reason: 'exited', exitCode: 0 });
    log.begin(A, 3);
    expect(log.append(A, 'session.message', message('again')).seq).toBe(7);
  });

  it('没有 begin 过的会话不能追加事件', () => {
    const { log } = onlineLog();
    expect(() => log.append(A, 'session.message', message('m'))).toThrow('never begun');
  });
});

describe('事件的出口', () => {
  it('每条事件做出来就立即交给出口，顺序不变', () => {
    const { log, sent } = onlineLog();
    log.begin(A);
    log.append(A, 'session.message', message('m1'));
    expect(sent.map((e) => e.seq)).toEqual([1]);
    log.append(A, 'session.message', message('m2'));
    expect(sent.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('交出去的每条事件都符合事件的定义，时间取自给定的时钟', () => {
    const at = new Date('2026-12-10T08:00:00.000Z');
    const { log, sent } = onlineLog(() => at);
    log.begin(A);
    log.append(A, 'session.started', { agentSessionId: 'c1', cwd: '/tmp/x' });
    log.append(A, 'session.message', message('hi'));
    log.append(A, 'session.ended', { reason: 'failed', exitCode: 1, error: { message: 'boom', detail: 'stderr' } });
    for (const event of sent) expect(eventSchema.safeParse(event).success).toBe(true);
    expect(sent.map((event) => event.ts)).toEqual([at.toISOString(), at.toISOString(), at.toISOString()]);
  });

  it('不留存：出口接上之前做出的事件不会补交', () => {
    const log = new EventLog();
    log.begin(A);
    log.append(A, 'session.message', message('before'));
    const sent: SessionEvent[] = [];
    log.online((event) => sent.push(event));
    log.append(A, 'session.message', message('after'));
    expect(sent.map((e) => e.seq)).toEqual([2]);
  });
});
