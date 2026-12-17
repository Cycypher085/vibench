import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { describe, expect, it } from 'vitest';
import type { Issue } from '@vibench/http';
import { indicationOf, issueLamp } from '../src/components/issue-state.tsx';
import { attentionLamp, categoryOfReasons } from '../src/lib/attention.ts';
import { mainSessionStanding, sessionRowLamp } from '../src/lib/session-card.ts';
import { at, issue, session } from './support/items.ts';
import type { IssueChanges } from '../src/storybook/issue-changes.ts';

// The lamp of an issue that waits for the user, and of its main session, follows the category of
// its reason as the user grouped them (2026-11-11 用户调整, kb/plans/2026-11-10-theme-settings/signal-colors.md
// 「Agent 的灯」): by default 回合结束 and 等待额度 yellow, 提问 and plan amber, 出错 red, 可以收尾
// green. Without one: at work blue, a draft white (idle), ended, cancelled and gone unlit. The words stay.

const byDefault = categoryOfReasons(undefined);
const waiting = (reason: string, fields: IssueChanges = {}) =>
  issue({ ...fields, run: { attention: { reason, since: at(1), note: null, reportId: null }, ...fields.run } });
const idle = () => session({ status: 'running', busy: false });

describe('有关注时，灯是原因所属分类的颜色', () => {
  it('默认归属：回合结束、打断、重新打开、等待额度、没交结论是停下来了，提问、plan、待你确认是要你决定，出错、要恢复是出了问题，确认通过、开发完成、等你合并是可以收尾', () => {
    for (const reason of ['turn_end', 'interrupted', 'reopened', 'usage_limit', 'verification_missing', 'review_missing'])
      expect(attentionLamp(reason, byDefault), reason).toBe('cat-stopped');
    for (const reason of ['question', 'plan', 'verification_needs_user', 'merge_needs_user'])
      expect(attentionLamp(reason, byDefault), reason).toBe('cat-decide');
    for (const reason of ['error', 'resume_needed', 'verification_failed', 'merge_incomplete', 'merge_verification_failed'])
      expect(attentionLamp(reason, byDefault), reason).toBe('cat-fault');
    for (const reason of ['verification_passed', 'development_done', 'merge_ready'])
      expect(attentionLamp(reason, byDefault), reason).toBe('cat-wrapup');
  });

  it('用户在外观页改了归属，灯跟着新的分类走', () => {
    const moved = categoryOfReasons({ turn_end: 'wrapup', error: 'stopped' });
    expect(attentionLamp('turn_end', moved)).toBe('cat-wrapup');
    expect(attentionLamp('error', moved)).toBe('cat-stopped');
    expect(attentionLamp('plan', moved)).toBe('cat-decide');
  });

  it('Web 不认识的原因不属于任何分类：仍是「等你」的灯，不画成灰（灰会和熄灭混在一起）', () => {
    expect(attentionLamp('future_reason', byDefault)).toBe('ask');
  });
});

describe('Issue 的灯（项目列表、看板、首页进行中、侧栏、Issue 栏底部的会话状态）', () => {
  const lamp = (held: Issue, categoryOf = byDefault) => issueLamp(held, indicationOf(held), categoryOf);

  it('回合结束（进程还在、没在问你）：「停下来了」的黄灯，字仍是「等你回复」', () => {
    const held = waiting('turn_end', { run: { session: idle() } });
    expect(lamp(held)).toBe('cat-stopped');
    expect(indicationOf(held).text).toBe('等你回复');
  });

  it('提问、plan：「要你决定」的灯，字仍是「Agent 在等你回答 / 审阅」', () => {
    const asking = waiting('question', { run: { session: session({ busy: true, waitingForUser: 'question' }) } });
    expect(lamp(asking)).toBe('cat-decide');
    expect(indicationOf(asking).text).toBe('Agent 在等你回答');
    expect(lamp(waiting('plan', { run: { session: session({ busy: true, waitingForUser: 'plan' }) } }))).toBe('cat-decide');
  });

  it('出错：「出了问题」的灯', () => {
    const fault = waiting('error', { run: { status: 'error', session: idle() } });
    expect(lamp(fault)).toBe('cat-fault');
    expect(indicationOf(fault).text).toBe('出错了，进程还在');
  });

  it('确认通过、进程已结束：「可以收尾」的灯，字仍是「进程已结束」', () => {
    const passed = waiting('verification_passed', {
      run: {
        status: 'pending_acceptance',
        session: session({ status: 'ended', busy: false, endedAt: at(2) }),
      },
    });
    expect(lamp(passed)).toBe('cat-wrapup');
    expect(indicationOf(passed).text).toBe('进程已结束');
  });

  it('等待额度（到点自动继续或等你按继续）：「停下来了」的灯', () => {
    const limited = (continueAt: string | null) =>
      waiting('usage_limit', {
        run: {
          status: 'usage_limited',
          session: session({ busy: false, usageLimit: { phase: 'waiting', hitAt: at(1), resetsAt: at(600), window: null, continueAt, manualReason: null } }),
        },
      });
    expect(lamp(limited(at(600)))).toBe('cat-stopped');
    expect(lamp(limited(null))).toBe('cat-stopped');
  });

  it('改了归属：回合结束归到「可以收尾」后是那一类的灯', () => {
    expect(lamp(waiting('turn_end', { run: { session: idle() } }), categoryOfReasons({ turn_end: 'wrapup' }))).toBe('cat-wrapup');
  });

  it('Agent 在工作（灯在呼吸）时仍是工作中，和「Agent 正在工作」那句话一致', () => {
    const working = waiting('turn_end', { run: { session: session({ busy: true }) } });
    expect(indicationOf(working)).toMatchObject({ tone: 'work', working: true, text: 'Agent 正在工作' });
    expect(lamp(working)).toBe('work');
  });

  it('关注只属于主会话：较早的会话的灯只说它自己', () => {
    const older = session({ id: 'ses_old', status: 'ended', busy: false, endedAt: at(1) });
    const held = waiting('turn_end', { run: { session: idle(), sessions: [older, idle()] } });
    expect(issueLamp(held, indicationOf(held, undefined, older), byDefault, older)).toBe('off');
    expect(issueLamp(held, indicationOf(held, undefined, held.run.session), byDefault, held.run.session)).toBe('cat-stopped');
  });

  it('没有关注时照旧：空闲（含搁置）白灯，工作中蓝灯，进程结束、会话中断、已取消熄灭', () => {
    expect(lamp(issue({ run: { session: idle() } }))).toBe('idle');
    expect(lamp(issue({ run: { shelf: { reason: 'turn_end', at: at(1) }, session: idle() } }))).toBe('idle');
    expect(lamp(issue({ run: { session: session({ busy: true }) } }))).toBe('work');
    expect(lamp(issue({ run: { session: session({ status: 'ended', busy: false, endedAt: at(1) }) } }))).toBe('off');
    expect(lamp(issue({ run: { session: session({ status: 'interrupted', busy: false }) } }))).toBe('off');
    expect(lamp(issue({ run: { status: 'cancelled', session: null } }))).toBe('off');
  });

  it('草稿是白灯（idle），不再熄灭；字仍是「草稿，还没有启动」', () => {
    expect(indicationOf(issue({ run: { status: 'draft', session: null } }))).toEqual({
      tone: 'idle',
      working: false,
      text: '草稿，还没有启动',
    });
  });
});

describe('会话列表里那一行的灯', () => {
  it('主会话在 Issue 有关注时跟分类走，字照旧', () => {
    const ended = waiting('turn_end', { run: { session: idle() } });
    expect(sessionRowLamp(ended, ended.run.session!, byDefault)).toEqual({ tone: 'cat-stopped', breathe: false, label: '空闲' });
    const asking = waiting('question', { run: { session: session({ busy: true, waitingForUser: 'question' }) } });
    expect(sessionRowLamp(asking, asking.run.session!, byDefault)).toEqual({ tone: 'cat-decide', breathe: false, label: '等你回答' });
    const fault = waiting('error', { run: { status: 'error', session: idle() } });
    expect(sessionRowLamp(fault, fault.run.session!, byDefault)).toEqual({ tone: 'cat-fault', breathe: false, label: '出错' });
    expect(sessionRowLamp(ended, ended.run.session!, categoryOfReasons({ turn_end: 'decide' })).tone).toBe('cat-decide');
  });

  it('较早的会话、没有关注的主会话、在工作的主会话照旧', () => {
    const older = session({ id: 'ses_old', busy: true, waitingForUser: 'question' });
    const held = waiting('turn_end', { run: { session: idle(), sessions: [older, idle()] } });
    expect(sessionRowLamp(held, older, byDefault)).toEqual({ tone: 'ask', breathe: false, label: '等你回答' });
    const calm = issue({ run: { session: idle() } });
    expect(sessionRowLamp(calm, calm.run.session!, byDefault)).toEqual({ tone: 'idle', breathe: false, label: '空闲' });
    const shelvedFault = issue({ run: { status: 'error', session: idle() } });
    expect(sessionRowLamp(shelvedFault, shelvedFault.run.session!, byDefault).tone).toBe('fault');
    const working = waiting('turn_end', { run: { session: session({ busy: true }) } });
    expect(sessionRowLamp(working, working.run.session!, byDefault)).toEqual({ tone: 'work', breathe: true, label: '工作中' });
  });
});

describe('手机 Issue 页底部那一条', () => {
  it('在等你时是分类的灯和「等你回复」，出错时是分类的灯和「出错」', () => {
    expect(mainSessionStanding(waiting('plan', { run: { session: session({ busy: true, waitingForUser: 'plan' }) } }), byDefault)).toEqual({
      tone: 'cat-decide',
      breathe: false,
      label: '等你回复',
    });
    expect(mainSessionStanding(waiting('turn_end', { run: { session: idle() } }), byDefault)).toEqual({
      tone: 'cat-stopped',
      breathe: false,
      label: '等你回复',
    });
    expect(mainSessionStanding(waiting('error', { run: { status: 'error', session: idle() } }), byDefault)).toEqual({
      tone: 'cat-fault',
      breathe: false,
      label: '出错',
    });
    expect(mainSessionStanding(waiting('turn_end', { run: { session: idle() } }), categoryOfReasons({ turn_end: 'fault' }))!.tone).toBe('cat-fault');
  });

  it('Agent 在工作（灯在呼吸）时和会话列表那一行一样：工作中的蓝灯，不套分类色，不说「等你回复」', () => {
    const working = waiting('turn_end', { run: { session: session({ busy: true, waitingForUser: null }) } });
    expect(sessionRowLamp(working, working.run.session!, byDefault)).toMatchObject({ tone: 'work', breathe: true });
    expect(mainSessionStanding(working, byDefault)).toEqual({ tone: 'work', breathe: true, label: 'Agent 在工作' });
    const reporting = waiting('turn_end', { run: { session: session({ busy: false, report: { ...EMPTY_REPORT, status: 'reporting', error: null, conclusion: null, at: at(2) } }) } });
    expect(mainSessionStanding(reporting, byDefault)).toEqual(sessionRowLamp(reporting, reporting.run.session!, byDefault));
  });
});
