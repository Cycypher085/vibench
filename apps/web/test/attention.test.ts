import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { describe, expect, it } from 'vitest';
import type { WorkbenchCard, WorktreeObservation } from '@vibench/http';
import * as attention from '../src/lib/attention.ts';
import { observation, worktree } from '../src/storybook/fixtures.ts';
import { at, issue, session } from './support/items.ts';

function card(id: string, since: string | null, reason = 'turn_end'): WorkbenchCard {
  return { issue: issue({ id, run: { attention: since ? { reason, since, note: null, reportId: null } : null } }), glance: { category: { name: '进行中', type: 'in_progress' }, dependencies: [] } };
}

describe('需要关注的原因', () => {
  it('等待额度：显示"等待额度"，内容是重置时间和下一步，操作是继续', () => {
    expect(attention.attentionLabel('usage_limit')).toBe('等待额度');
    expect(attention.attentionTasks.usage_limit).toEqual({ label: '等待额度', content: '重置时间和下一步', actions: ['continue'] });
  });

  it('验证会话的回合结束：通过了、待你确认都等你确认（确认通过、返工，或接着发消息），没通过可以返工，没给结论可以让它补交', () => {
    expect(attention.attentionTasks.verification_passed).toEqual({ label: '验证通过了，等你确认', content: '报告的开头', actions: ['accept', 'rework', 'reply'] });
    expect(attention.attentionTasks.verification_needs_user).toEqual({ label: '待你确认', content: '待确认项和回报结论', actions: ['accept', 'rework', 'reply'] });
    expect(attention.attentionTasks.verification_failed).toEqual({ label: '验证没通过', content: '报告的开头', actions: ['rework', 'reply'] });
    expect(attention.attentionTasks.verification_missing).toEqual({ label: '验证会话没有给出结论', content: 'Agent 最后一段话', actions: ['reply'] });
  });
});

describe('后台任务超时不是等待原因', () => {
  it('操作表、分类里都没有它；旧值按不认识的原因显示，不当成别的原因', () => {
    expect(Object.hasOwn(attention.attentionTasks, 'background_stopped')).toBe(false);
    expect(attention.attentionCategory('background_stopped')).toBeUndefined();
    expect(attention.attentionHeading('background_stopped')).toBe('需要关注：background_stopped');
  });
});

describe('自动恢复失败：resume_needed 的 note 是 startError 的 code，原文在 errorText（KI-85）', () => {
  const refused = (note: string, errorText: string | null) =>
    issue({ run: { errorText, attention: { reason: 'resume_needed', since: at(1), note, reportId: null } } });

  it('具体内容：有专门说法的 code 用启动失败时的说法，没有的用原文第一行，原文也没有就写 code', () => {
    expect(attention.waitingDetail(refused('worktree_missing', 'worktree 的目录不在了。手动恢复之后点「重新检查」').run, {}))
      .toBe('自动恢复失败：worktree 的目录不在了');
    expect(attention.waitingDetail(refused('agent_not_authenticated', '请先在设备上登录所选 Agent\n第二行').run, {}))
      .toBe('自动恢复失败：请先在设备上登录所选 Agent');
    expect(attention.cardDetail(refused('model_unavailable', null).run, {})).toBe('自动恢复失败：model_unavailable');
  });

  it('三种固定的 note 照旧，不当成启动失败', () => {
    expect(attention.waitingDetail(refused('recently_resumed', null).run, {})).toBe('5 分钟内已经自动恢复过一次');
    expect(attention.resumeRefusal(refused('session_lost', null).run)).toBeNull();
    expect(attention.resumeRefusal(issue({ run: { attention: { reason: 'error', since: at(1), note: null, reportId: null } } }).run)).toBeNull();
  });

  it('待你处理拿到 code、说法和原文', () => {
    expect(attention.resumeRefusal(refused('worktree_missing', 'worktree 的目录不在了。手动恢复之后点「重新检查」').run)).toEqual({
      code: 'worktree_missing',
      reason: 'worktree 的目录不在了',
      detail: 'worktree 的目录不在了。手动恢复之后点「重新检查」',
    });
    expect(attention.resumeRefusal(refused('agent_not_authenticated', '请先在设备上登录所选 Agent').run)).toEqual({
      code: 'agent_not_authenticated',
      reason: undefined,
      detail: '请先在设备上登录所选 Agent',
    });
  });

  const SETTINGS = '/Users/me/.claude/settings.json';
  const IN_ICLOUD = '/Users/me/Library/Mobile Documents/com~apple~CloudDocs/share/settings.json';

  it('隐私授权：哪台设备在等授权、怎么做，摊开的是翻成中文的位置，没有英文原文', () => {
    const lines = `iCloud Drive, waiting for permission: ${SETTINGS} -> ${IN_ICLOUD}`;
    const refusal = attention.resumeRefusal(refused('privacy_pending', lines).run, { device: 'Atlas' });
    expect(refusal).toMatchObject({
      code: 'privacy_pending',
      reason: 'Atlas 在等你允许 vibench 访问「iCloud 云盘」',
      detail: `iCloud 云盘，在等授权：${SETTINGS} → ${IN_ICLOUD}`,
    });
    expect(refusal!.hint).toContain('点「允许」，再发一条消息');
    expect(refusal!.raw).toBeUndefined();
  });

  it('意外错误和超时：说清是哪台设备、怎么做，英文原文不摊开，收进诊断信息', () => {
    const crash = attention.resumeRefusal(refused('internal_error', 'Query closed before response received').run, { device: 'Atlas' });
    expect(crash).toMatchObject({ code: 'internal_error', reason: 'Atlas 上出了意外错误', detail: null, raw: 'Query closed before response received' });
    expect(crash!.hint).toContain('vibench logs dispatcher');
    const slow = attention.resumeRefusal(refused('agent_timeout', 'claude inspection did not finish within 25 s').run, { device: 'Atlas', agent: 'claude' });
    expect(slow).toMatchObject({ reason: 'Atlas 上的 Claude Code 25 秒内没有答复', detail: null, raw: 'claude inspection did not finish within 25 s' });
    expect(slow!.hint).toContain('可以再发一条消息');
    expect(attention.resumeRefusal(refused('command_timeout', null).run, { device: 'Atlas' })).toMatchObject({ reason: 'Atlas 没有按时答复', detail: null });
    expect(attention.resumeRefusal(refused('command_timeout', null).run)!.raw).toBeUndefined();
  });

  it('检查 Agent 没得到答复（agent_check_unanswered，KI-122）：说清检查的是哪台设备上的哪个 Agent，可以再发一条消息，原文收进诊断信息', () => {
    const unanswered = attention.resumeRefusal(refused('agent_check_unanswered', '等待 Dispatcher 答复超时').run, { device: 'Atlas', agent: 'claude' });
    expect(unanswered).toMatchObject({ code: 'agent_check_unanswered', reason: '检查 Atlas 上的 Claude Code 时没有得到答复', detail: null, raw: '等待 Dispatcher 答复超时' });
    expect(unanswered!.hint).toContain('可以再发一条消息');
    expect(attention.notResumedText('agent_check_unanswered', '等待 Dispatcher 答复超时')).toBe('自动恢复失败：检查设备上的 Agent 时没有得到答复');
  });

  it('不知道设备名时说「设备」', () => {
    expect(attention.resumeRefusal(refused('privacy_denied', 'Documents, denied: /Users/me/Documents/demo').run)!.reason)
      .toBe('设备上的 vibench 没有访问「文稿」的权限');
  });

  it('侧栏卡片和通知的一行：设备自己的错误和待你处理说得一样，带上会话所在设备的名字', () => {
    const lines = `iCloud Drive, waiting for permission: ${SETTINGS} -> ${IN_ICLOUD}`;
    const privacy = refused('privacy_pending', lines);
    expect(attention.waitingDetail(privacy.run, {}, Date.now(), 'Atlas')).toBe('自动恢复失败：Atlas 在等你允许 vibench 访问「iCloud 云盘」');
    expect(attention.cardDetail(privacy.run, {}, Date.now(), 'Atlas')).toBe('自动恢复失败：Atlas 在等你允许 vibench 访问「iCloud 云盘」');
    expect(attention.cardDetail(refused('internal_error', 'Query closed before response received').run, {}, Date.now(), 'Atlas'))
      .toBe('自动恢复失败：Atlas 上出了意外错误');
    const slow = issue({
      run: {
        errorText: 'claude inspection did not finish within 25 s',
        attention: { reason: 'resume_needed', since: at(1), note: 'agent_timeout', reportId: null },
        session: session({ agent: 'claude' }),
      },
    });
    expect(attention.cardDetail(slow.run, {}, Date.now(), 'Atlas')).toBe('自动恢复失败：Atlas 上的 Claude Code 25 秒内没有答复');
    expect(attention.notResumedText('dispatcher_offline', null, { device: 'Atlas' })).toBe('自动恢复失败：Atlas 离线');
  });

  it('侧栏卡片和通知的一行：不知道设备名时说「设备」，别的错误码照旧', () => {
    expect(attention.waitingDetail(refused('privacy_denied', 'Documents, denied: /Users/me/Documents/demo').run, {}))
      .toBe('自动恢复失败：设备上的 vibench 没有访问「文稿」的权限');
    expect(attention.cardDetail(refused('worktree_missing', 'worktree 的目录不在了').run, {}, Date.now(), 'Atlas'))
      .toBe('自动恢复失败：worktree 的目录不在了');
  });
});

describe('Workbench 侧栏卡片上的具体内容', () => {
  const lastText = { excerpt: '我把首页的排序改好了，接下来', at: at(1) };
  const waiting = (reason: string) => issue({ run: { attention: { reason, since: at(1), note: null, reportId: null } } });

  it('不写 Agent 最后一段话的开头：回合结束、被打断、验证会话没有给出结论', () => {
    for (const reason of ['turn_end', 'interrupted', 'verification_missing']) {
      expect(attention.waitingDetail(waiting(reason).run, { lastText })).toBe(lastText.excerpt);
      expect(attention.cardDetail(waiting(reason).run, { lastText })).toBe('');
    }
  });

  it('其余照旧：提问写第一题，plan 写版本和标题', () => {
    expect(attention.cardDetail(waiting('question').run, { lastText, question: { first: '用哪个库？', count: 2 } })).toBe('用哪个库？（共 2 题）');
    expect(attention.cardDetail(waiting('plan').run, { lastText, plan: { itemId: 'ii_1', version: 2, title: '计划' } })).toBe('V2 · 计划');
  });
});

describe('To Merge 的四种关注', () => {
  const MERGE_REASONS = ['merge_ready', 'merge_incomplete', 'merge_verification_failed', 'merge_needs_user'] as const;
  const waiting = (reason: string, fields: Parameters<typeof issue>[0] = {}) =>
    issue({ ...fields, run: { workspace: 'worktree', status: 'pending_merge', toMergeAt: at(0), attention: { reason, since: at(1), note: null, reportId: null }, ...fields.run } });

  it('等你合并点 Merge；合并没有完成可以再合并或回复；验证没通过可以回复或返工；已合并还有项目要确认点完成', () => {
    expect(attention.attentionTasks.merge_ready).toEqual({ label: '等你合并', content: '目标分支、任务分支和要合并的提交', actions: ['merge'] });
    expect(attention.attentionTasks.merge_incomplete).toEqual({ label: '合并没有完成', content: 'Reporter 的结论', actions: ['merge', 'reply'] });
    expect(attention.attentionTasks.merge_verification_failed).toEqual({ label: '合并后验证没通过', content: '验证报告的开头', actions: ['reply', 'rework'] });
    expect(attention.attentionTasks.merge_needs_user).toEqual({ label: '已合并，还有项目要你确认', content: '待确认项和回报结论', actions: ['accept'] });
    for (const reason of MERGE_REASONS) {
      expect(attention.attentionLabel(reason)).toBe(attention.attentionTasks[reason].label);
      expect(attention.attentionHeading(reason)).toBe(attention.attentionTasks[reason].label);
    }
  });

  it('等你合并：写明把哪个分支合到哪个分支，有几个提交，有没提交的改动也写上', () => {
    const ready = (seen: Partial<WorktreeObservation> | null) =>
      waiting('merge_ready', { run: { worktree: worktree({ branch: 'vibench/12', target: 'main', observation: seen && observation(seen) }) } });
    expect(attention.waitingDetail(ready({ ahead: 3, dirty: 0 }).run, {})).toBe('把 vibench/12 合并到 main · 3 个提交');
    expect(attention.waitingDetail(ready({ ahead: 3, dirty: 2 }).run, {})).toBe('把 vibench/12 合并到 main · 3 个提交 · 2 处未提交的改动');
    expect(attention.waitingDetail(ready({ ahead: 0, dirty: 1 }).run, {})).toBe('把 vibench/12 合并到 main · 1 处未提交的改动');
    // Not looked at yet, or git could not tell: only the branches.
    expect(attention.waitingDetail(ready(null).run, {})).toBe('把 vibench/12 合并到 main');
    expect(attention.waitingDetail(ready({ ahead: null, dirty: null }).run, {})).toBe('把 vibench/12 合并到 main');
    // What a Web Push carries has no worktree.
    const pushed = { attention: ready(null).run.attention, errorText: null, session: null };
    expect(attention.waitingDetail(pushed, {})).toBe('');
  });

  it('合并没有完成：Reporter 的结论；还没有结论时什么都不写', () => {
    const report = { ...EMPTY_REPORT, status: 'reported' as const, error: null, conclusion: '解决了冲突，测试没过，没有合并。', at: at(2) };
    expect(attention.waitingDetail(waiting('merge_incomplete', { run: { session: session({ source: 'merge', report }) } }).run, {})).toBe('解决了冲突，测试没过，没有合并。');
    expect(attention.waitingDetail(waiting('merge_incomplete', { run: { session: session({ source: 'merge', report: null }) } }).run, {})).toBe('');
  });

  it('合并后验证没通过：第几次验证，标明是合并时的验证', () => {
    const verification = { number: 3, verdict: 'fail', submittedAt: at(2) };
    expect(attention.waitingDetail(waiting('merge_verification_failed', { run: { session: session({ source: 'merge', verification }) } }).run, {})).toBe('第 3 次验证（合并时）· 结论是不通过');
    expect(attention.waitingDetail(waiting('merge_verification_failed', { run: { session: session({ source: 'merge', verification: null }) } }).run, {})).toBe('合并时的验证 · 结论是不通过');
  });

  it('已合并还有项目要你确认：Push 带数量时写还有 N 项，卡片没有数量时不编造', () => {
    const held = waiting('merge_needs_user', { run: { session: session({ source: 'merge', verification: { number: 2, verdict: 'needs_user', submittedAt: at(2) } }) } });
    expect(attention.waitingDetail(held.run, {})).toBe('有项目待你确认');
    expect(attention.waitingDetail({ ...held.run, session: { ...held.run.session!, verification: { number: 2, confirmCount: 2 } } }, {})).toBe('还有 2 项要你确认');
  });

  it('等你合并是你刚点出来的，不弹系统通知，但记下了这次等待；之后的合并结果照常提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', at(11), 'merge_ready')], at(10));
    expect(first.cards).toEqual([]);
    expect(first.seen.get('i')).toBe(at(11));
    for (const reason of ['merge_incomplete', 'merge_verification_failed', 'merge_needs_user'])
      expect(attention.newAttentions(first.seen, [card('i', at(12), reason)], at(10)).cards, reason).toHaveLength(1);
  });
});

describe('newAttentions 通知候选与持久去重状态', () => {
  it('首次快照屏蔽打开前与恰好打开时的关注，打开后真正产生的关注仍可提醒', () => {
    const result = attention.newAttentions(undefined, [card('old', at(0)), card('boundary', at(10)), card('new', at(11))], at(10));
    expect(result.cards.map(c => c.issue.id)).toEqual(['new']);
    expect([...result.seen]).toEqual([['old', at(0)], ['boundary', at(10)], ['new', at(11)]]);
  });

  it('无关注首次快照不产生候选，之后新关注会提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', null)], at(10));
    expect(first.cards).toEqual([]);
    expect(attention.newAttentions(first.seen, [card('i', at(11))], at(10)).cards).toHaveLength(1);
  });

  it('重复推送与相同 since 的原因升级、标题更新不会重复提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', at(11))], at(10));
    const changed = card('i', at(11), 'question');
    changed.issue.title = '新标题';
    expect(attention.newAttentions(first.seen, [changed], at(10)).cards).toEqual([]);
  });

  it('清除关注后保留记忆，断线读回同 since 不再提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', at(11))], at(10));
    const clear = attention.newAttentions(first.seen, [card('i', null)], at(10));
    expect(clear.seen.get('i')).toBe(at(11));
    expect(attention.newAttentions(clear.seen, [card('i', at(11))], at(10)).cards).toEqual([]);
  });

  it('卡片暂时缺失或重连空列表不删除记忆，旧快照不重新提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', at(11))], at(10));
    const disconnected = attention.newAttentions(first.seen, [], at(10));
    expect(disconnected.seen.get('i')).toBe(at(11));
    expect(attention.newAttentions(disconnected.seen, [card('i', at(11))], at(10)).cards).toEqual([]);
  });

  it('乱序更旧 since 不提醒也不降低水位，真正更新的 since 才提醒', () => {
    const first = attention.newAttentions(undefined, [card('i', at(15))], at(10));
    const old = attention.newAttentions(first.seen, [card('i', at(12))], at(10));
    expect(old.cards).toEqual([]);
    expect(old.seen.get('i')).toBe(at(15));
    const newer = attention.newAttentions(old.seen, [card('i', at(16), 'reopened')], at(10));
    expect(newer.cards.map(c => c.issue.run.attention?.since)).toEqual([at(16)]);
  });

  it('不同 Issue 的同 since 是不同身份，用户打断和重开照常提醒', () => {
    const result = attention.newAttentions(undefined, [card('a', at(11), 'interrupted'), card('b', at(11), 'reopened')], at(10));
    expect(result.cards.map(c => c.issue.id)).toEqual(['a', 'b']);
  });

  it('同批重复卡片只提醒一次', () => {
    const input = card('i', at(11));
    expect(attention.newAttentions(undefined, [input, input], at(10)).cards).toEqual([input]);
  });

  it('同批乱序副本只考虑 updatedAt 最新的卡片，清除响应胜过旧关注', () => {
    const old = card('i', at(11));
    old.issue.revision = at(11);
    const cleared = card('i', null);
    cleared.issue.revision = at(12);
    expect(attention.newAttentions(undefined, [cleared, old], at(10)).cards).toEqual([]);
    expect(attention.newAttentions(undefined, [old, cleared], at(10)).cards).toEqual([]);
  });

  it('同批被清除响应覆盖的旧关注也消费身份，之后重连不能追发', () => {
    const old = card('i', at(11));
    old.issue.revision = at(11);
    const cleared = card('i', null);
    cleared.issue.revision = at(12);
    const first = attention.newAttentions(undefined, [cleared, old], at(10));
    expect(attention.newAttentions(first.seen, [old], at(10)).cards).toEqual([]);
    expect(first.seen.get('i')).toBe(at(11));
  });

  it('时间比较按实际时刻，兼容时区偏移与毫秒边界', () => {
    const opened = '2026-09-28T18:00:10+08:00';
    const result = attention.newAttentions(undefined, [card('equal', at(10)), card('new', '2026-09-28T18:00:10.001+08:00')], opened);
    expect(result.cards.map(c => c.issue.id)).toEqual(['new']);
    expect(attention.newAttentions(result.seen, [card('new', '2026-09-28T10:00:10.001Z')], opened).cards).toEqual([]);
  });

  it('在前台或无通知权限时也应消费候选，之后进入后台不能追发', () => {
    const foreground = attention.newAttentions(undefined, [card('i', at(11))], at(10));
    expect(foreground.cards).toHaveLength(1);
    expect(attention.newAttentions(foreground.seen, [card('i', at(11))], at(10)).cards).toEqual([]);
  });

  it.each(['draft', 'done', 'cancelled'])('%s 即使带旧关注也不提醒', status => {
    const ended = card('i', at(11));
    ended.issue.run.status = status;
    expect(attention.newAttentions(undefined, [ended], at(10)).cards).toEqual([]);
  });

  it('未知原因仍可提醒，候选保留完整卡片供标题与项目定位', () => {
    const input = card('i', at(11), 'future');
    expect(attention.newAttentions(undefined, [input], at(10)).cards).toEqual([input]);
  });

  it('不修改调用方 map、卡片或输入顺序', () => {
    const previous = new Map([['old', at(5)]]);
    const input = [card('i', at(11))];
    const original = structuredClone(input);
    const result = attention.newAttentions(previous, input, at(10));
    expect([...previous]).toEqual([['old', at(5)]]);
    expect(input).toEqual(original);
    expect(result.seen).not.toBe(previous);
  });

  it('重新打开页面以新的 openedAt 过滤旧关注，不需要跨页面存储', () => {
    expect(attention.newAttentions(undefined, [card('i', at(11))], at(12)).cards).toEqual([]);
  });
});

// kb/plans/2026-11-10-theme-settings/index.md「待你处理的分类」: each reason falls in one of four categories,
// which give its colour and are what 待你处理 filters by. Only the Web knows them (the server does not).
describe('待你处理的分类', () => {
  const REASONS = Object.keys(attention.attentionTasks) as (keyof typeof attention.attentionTasks)[];
  const members = (category: attention.AttentionCategory) =>
    REASONS.filter(reason => attention.attentionCategory(reason) === category).sort();

  it('四个分类按出了问题、要你决定、停下来了、可以收尾的顺序排', () => {
    expect(attention.ATTENTION_CATEGORIES).toEqual([
      { id: 'fault', label: '出了问题' },
      { id: 'decide', label: '要你决定' },
      { id: 'stopped', label: '停下来了' },
      { id: 'wrapup', label: '可以收尾' },
    ]);
  });

  it('19 个原因都有默认分类，各分类的成员和总 plan 一致', () => {
    expect(REASONS).toHaveLength(19);
    expect(Object.keys(attention.DEFAULT_REASON_CATEGORY).sort()).toEqual([...REASONS].sort());
    expect(members('fault')).toEqual(['error', 'merge_incomplete', 'merge_verification_failed', 'queue_failed', 'resume_needed', 'verification_failed']);
    expect(members('decide')).toEqual(['merge_needs_user', 'plan', 'question', 'verification_needs_user']);
    expect(members('stopped')).toEqual(['interrupted', 'reopened', 'review_missing', 'turn_end', 'usage_limit', 'verification_missing']);
    expect(members('wrapup')).toEqual(['development_done', 'merge_ready', 'verification_passed']);
  });

  it('Web 不认识的原因不归入任何分类，改归属也不能把它放进去', () => {
    expect(attention.attentionCategory('future_reason')).toBeUndefined();
    expect(attention.attentionCategory('toString')).toBeUndefined();
    expect(attention.attentionCategory('future_reason', { future_reason: 'fault' })).toBeUndefined();
  });

  it('改归属能把一个原因改到别的分类，其余的仍按默认', () => {
    const overrides = { turn_end: 'wrapup' as const };
    expect(attention.attentionCategory('turn_end', overrides)).toBe('wrapup');
    expect(attention.attentionCategory('interrupted', overrides)).toBe('stopped');
    expect(attention.attentionCategory('turn_end')).toBe('stopped');
  });

  it('分类对应的配色项是 cat-<分类>', () => {
    expect(attention.ATTENTION_CATEGORIES.map(({ id }) => attention.categorySlot(id))).toEqual(['cat-fault', 'cat-decide', 'cat-stopped', 'cat-wrapup']);
  });

  it('不在任何分类里的原因用中性灰', () => {
    expect(attention.categoryPaint(attention.attentionCategory('future_reason'))).toBe('neutral');
    expect(attention.categoryPaint(attention.attentionCategory('error'))).toBe('cat-fault');
  });

  const cards = [
    card('a', at(1), 'error'),
    card('b', at(2), 'question'),
    card('c', at(3), 'plan'),
    card('d', at(4), 'future_reason'),
    card('e', at(5), 'verification_passed'),
    card('f', at(6), 'question'),
  ];
  const byDefault = (reason: string) => attention.attentionCategory(reason);

  it('按分类计数：总数包括不认识的原因，没有的分类是 0', () => {
    expect(attention.categoryCounts(cards, byDefault)).toEqual({ total: 6, fault: 1, decide: 3, stopped: 0, wrapup: 1 });
    expect(attention.categoryCounts([], byDefault)).toEqual({ total: 0, fault: 0, decide: 0, stopped: 0, wrapup: 0 });
  });

  it('计数和筛选都按传入的归属判断', () => {
    const moved = (reason: string) => attention.attentionCategory(reason, { plan: 'stopped' });
    expect(attention.categoryCounts(cards, moved)).toMatchObject({ decide: 2, stopped: 1 });
    expect(attention.cardsInCategory(cards, 'stopped', moved).map(c => c.issue.id)).toEqual(['c']);
  });

  it('只看一类时保持原来的顺序，不认识的原因不在任何一类里；null 是全部，原样返回', () => {
    expect(attention.cardsInCategory(cards, 'decide', byDefault).map(c => c.issue.id)).toEqual(['b', 'c', 'f']);
    expect(attention.cardsInCategory(cards, 'stopped', byDefault)).toEqual([]);
    expect(attention.cardsInCategory(cards, null, byDefault)).toBe(cards);
  });

  // 外观设置 (kb/plans/2026-11-10-theme-settings/appearance-settings.md): the user moves a reason to another
  // category on the appearance page; the account keeps the reasons moved (`settings.reasons`).
  it('categoryOfReasons：没有改归属时按默认；改过归属的原因计入新的分类、筛选也按它', () => {
    const byDefaultToo = attention.categoryOfReasons(undefined);
    for (const reason of REASONS) expect(byDefaultToo(reason)).toBe(attention.attentionCategory(reason));
    expect(byDefaultToo('future_reason')).toBeUndefined();

    const waiting = [...cards, card('g', at(7), 'verification_missing')];
    expect(attention.categoryCounts(waiting, byDefaultToo)).toMatchObject({ fault: 1, stopped: 1 });
    const moved = attention.categoryOfReasons({ verification_missing: 'fault' });
    expect(moved('verification_missing')).toBe('fault');
    expect(attention.categoryPaint(moved('verification_missing'))).toBe('cat-fault');
    expect(attention.categoryCounts(waiting, moved)).toEqual({ total: 7, fault: 2, decide: 3, stopped: 0, wrapup: 1 });
    expect(attention.cardsInCategory(waiting, 'fault', moved).map(c => c.issue.id)).toEqual(['a', 'g']);
    expect(moved('future_reason')).toBeUndefined();
  });
});
