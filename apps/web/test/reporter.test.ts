import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { canReport } from '../src/lib/reporter.ts';
import { describe, expect, it } from 'vitest';
import { sessionLamp } from '../src/lib/session-card.ts';
import { attentionLabel, waitingDetail } from '../src/lib/attention.ts';
import { followUpForm, followUpRequestBody } from '../src/lib/follow-ups.ts';
import { artifactSubmissions } from '../src/lib/artifact-submissions.ts';
import { at, issue, session } from './support/items.ts';

describe('Reporter 回报的显示规则', () => {
  it('普通 Issue 没有确认项数量时不编造零项，Push 有数量时照给定值', () => {
    const held = issue({ run: { attention: { reason: 'verification_needs_user', since: new Date().toISOString(), note: null, reportId: null }, session: session({ verification: { number: 1, verdict: 'needs_user', submittedAt: new Date().toISOString() } }) } });
    expect(waitingDetail(held.run, {}, Date.now())).toBe('有项目待你确认');
    expect(waitingDetail({ ...held.run, session: { ...held.run.session!, verification: { number: 1, confirmCount: 2 } } }, {}, Date.now())).toBe('还有 2 项要你确认');
  });
  it('空闲会话正在回报时显示整理中，是工作中的灯（work）', () => {
    expect(sessionLamp(session({ busy: false, report: { ...EMPTY_REPORT, status: 'reporting', error: null, conclusion: null, at: new Date().toISOString() } }))).toMatchObject({ label: '整理中', tone: 'work' });
  });
  it('新关注有明确说法', () => {
    expect(attentionLabel('development_done')).toBe('开发完成，等你看');
    expect(attentionLabel('verification_needs_user')).toBe('待你确认');
  });
  it('新 Issue 默认自动验证，可以改为不验证', () => {
    const form = followUpForm();
    expect(followUpRequestBody(form).verificationMode).toBe('auto');
    expect(followUpRequestBody({ ...form, verification: { on: false, own: null } }).verificationMode).toBe('off');
  });
  it('产物区只取产物提交，旧验证与 Code Review 记录不混入', () => {
    expect(artifactSubmissions([{ kind: 'verification', id: 'acs_old', number: 1, sessionId: 'old', verdict: 'pass', submittedAt: '2026-11-07T00:00:00Z', report: null, verificationPlan: null, files: [], conclusion: '旧结论', confirmItems: [], invalidatedAt: null }])).toEqual([]);
  });
});

it('To Merge 里的合并会话可以重新回报；中途合并（没有标记）和结束的 Issue 不能', () => {
  const merging = session({ source: 'merge', busy: false });
  expect(canReport(issue({ run: { toMergeAt: at(1), status: 'pending_merge', session: merging } }), merging)).toBe(true);
  expect(canReport(issue({ run: { toMergeAt: null, session: merging } }), merging)).toBe(false);
  expect(canReport(issue({ run: { toMergeAt: at(1), status: 'done', session: merging } }), merging)).toBe(false);
  for (const source of ['report', 'summary'] as const) {
    const side = session({ source, busy: false });
    expect(canReport(issue({ run: { toMergeAt: at(1), session: side } }), side)).toBe(false);
  }
});

it('只读的主会话不能重新回报（Server 回 409 session_read_only）', () => {
  const idle = session({ busy: false });
  expect(canReport(issue({ run: { session: idle } }), idle)).toBe(true);
  for (const readOnly of ['legacy', 'dead'] as const) {
    const held = session({ busy: false, readOnly });
    expect(canReport(issue({ run: { session: held } }), held)).toBe(false);
  }
});

it('暂停连接的空闲主会话可以重新回报，恢复中和等待用户时不能', () => {
  const s = session({ status: 'interrupted', paused: true, busy: false });
  const i = issue({ run: { session: s } });
  expect(canReport(i, s)).toBe(true);
  for (const patch of [{ paused: false }, { busy: true }, { status: 'starting' }, { planMode: true }, { report: { ...EMPTY_REPORT, status: 'reporting', error: null, conclusion: null, at: '2026-11-08T00:00:00Z' } }] as const)
    expect(canReport(i, { ...s, ...patch })).toBe(false);
});
