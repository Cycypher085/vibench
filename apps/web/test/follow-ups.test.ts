import { describe, expect, it } from 'vitest';
import type { AgentEntry, FollowUpAgentSettings } from '../src/lib/api/types.ts';
import { BUILT_IN_EXECUTION } from '../src/lib/agent-picker.ts';
import {
  builtInExecution,
  executeCurrent,
  executeSelection,
  FOLLOW_UP_NAMES,
  FOLLOW_UP_ROWS,
  followCurrent,
  followUpDefaultText,
  followUpForm,
  followUpRequestBody,
  followUpSetting,
  followUpEdited,
  rowSummary,
  rowsToCheck,
} from '../src/lib/follow-ups.ts';
import { at, issue } from './support/items.ts';

// 后续会话 (session-kinds spec A「后续会话」「执行的配置」): the four rows of the issue form, 执行,
// Code Review, 验证 and 合并, as it edits them and sends them; what a row that follows the prompts
// page runs on (执行: the prompts page, then the built-in default; the others: the prompts page, then
// what 执行 runs on); which configurations a start checks; the issue's details. The rules are the
// server's (kb/docs/server-api.md「Agent、Model 与 Effort」); the web only shows them.

/** A Codex directory with one model whose default effort is medium. */
const codex: AgentEntry[] = [
  {
    agent: 'codex',
    provider: null,
    canRunCoordinator: false,
    capabilities: { planMode: true, questions: true, side: false },
    checkedAt: at(0),
    stale: false,
    inspection: {
      agent: 'codex',
      installed: true,
      authenticated: true,
      version: '1.0.0',
      models: [
        {
          id: 'gpt-6',
          displayName: 'GPT-6',
          isDefault: true,
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
        },
      ],
    },
  },
];

/** A Claude directory whose Opus has no xhigh. */
const claudeWithoutXhigh: AgentEntry[] = [
  {
    agent: 'claude',
    latest: { opus: 'claude-opus-5-5' },
    provider: 'subscription',
    canRunCoordinator: false,
    capabilities: { planMode: true, questions: true, side: true },
    checkedAt: at(0),
    stale: false,
    inspection: {
      agent: 'claude',
      installed: true,
      authenticated: true,
      version: '3.0.0',
      models: [
        {
          id: 'claude-opus-5-5',
          displayName: 'Opus',
          isDefault: true,
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'high',
        },
      ],
    },
  },
];

const EXECUTION = { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' } as const;
const SONNET = { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'low' } as const;
const GPT = { agent: 'codex', model: 'gpt-6', effort: 'high' } as const;
const NONE: FollowUpAgentSettings = { execute: null, review: null, verification: null, merge: null };
/** An issue whose execute row follows the prompts page, as a new one does. */
const following = (changes: Parameters<typeof issue>[0] = {}) =>
  issue({ ...changes, run: { executeAgent: null, executeModel: null, executeEffort: null, ...changes.run } }).run;

describe('后续会话的四行', () => {
  it('从上到下是执行、Code Review、验证、合并，名字就是这几个', () => {
    expect(FOLLOW_UP_ROWS).toEqual(['execute', 'review', 'verification', 'merge']);
    expect(FOLLOW_UP_ROWS.map((kind) => FOLLOW_UP_NAMES[kind])).toEqual(['执行', 'Code Review', '验证', '合并']);
  });

  it('新 Issue：执行跟随，验证勾选、Code Review 不勾，各行都跟随提示词页', () => {
    expect(followUpForm()).toEqual({
      execute: { own: null },
      review: { on: false, own: null },
      verification: { on: true, own: null },
      merge: { own: null },
    });
  });

  it('草稿和已启动的 Issue：照它存的勾选；三项都是 null 是跟随，任一不是 null 就是单独选的', () => {
    expect(followUpForm(following({ run: { autoReview: true, verificationMode: 'off' } }))).toEqual({
      execute: { own: null },
      review: { on: true, own: null },
      verification: { on: false, own: null },
      merge: { own: null },
    });
    expect(
      followUpForm(issue({ run: { reviewAgent: 'codex', reviewModel: 'gpt-6', reviewEffort: 'high' } }).run).review.own,
    ).toEqual(GPT);
  });

  it('执行一行：照 execute* 三项；升级上来的 Issue 存的是原来的执行配置，effort 为 null 也是单独选的', () => {
    expect(
      followUpForm(issue({ run: { executeAgent: 'codex', executeModel: 'gpt-6', executeEffort: 'high' } }).run).execute,
    ).toEqual({ own: GPT });
    expect(
      followUpForm(
        issue({ run: { executeAgent: 'claude', executeModel: 'claude-sonnet-5-5', executeEffort: null } }).run,
      ).execute,
    ).toEqual({ own: { agent: 'claude', model: 'claude-sonnet-5-5', effort: null } });
  });

  it('执行一行只存了一部分：缺的那项按内置默认补齐，从不按初始会话的配置', () => {
    // As the server's followUpSelection merges: the base of the execute row is the built-in default.
    const initial = { agent: 'codex', model: 'gpt-6', effort: 'high' } as const;
    expect(followUpForm(following({ run: { ...initial, executeModel: 'claude-sonnet-5-5' } })).execute).toEqual({
      own: { agent: 'claude', model: 'claude-sonnet-5-5', effort: null },
    });
    expect(followUpForm(following({ run: { ...initial, executeEffort: 'low' } })).execute).toEqual({
      own: { agent: 'claude', model: 'opus', effort: 'low' },
    });
    // Another agent without a model has none: the user picks one.
    expect(
      followUpForm(following({ run: { agent: 'claude', model: 'claude-opus-5-5', executeAgent: 'codex' } })).execute,
    ).toEqual({
      own: { agent: 'codex', model: '', effort: null },
    });
  });

  it('其他行只存了一部分：缺的那项按执行的结果补齐（单独选的、提示词页的、内置默认），effort 就是这一行的', () => {
    expect(
      followUpForm(
        issue({
          run: {
            agent: 'claude',
            model: 'claude-opus-5-5',
            executeAgent: 'codex',
            executeModel: 'gpt-6',
            verificationEffort: 'low',
          },
        }).run,
      ).verification.own,
    ).toEqual({ agent: 'codex', model: 'gpt-6', effort: 'low' });
    // The execute row following: what the prompts page has for it, else the built-in default; never
    // the initial session's.
    const merge = following({ run: { agent: 'codex', model: 'gpt-6', mergeEffort: 'low' } });
    expect(followUpForm(merge, { ...NONE, execute: GPT }).merge).toEqual({ own: { ...GPT, effort: 'low' } });
    expect(followUpForm(merge, NONE).merge).toEqual({
      own: { agent: 'claude', model: 'opus', effort: 'low' },
    });
    expect(followUpForm(merge).merge).toEqual({ own: { agent: 'claude', model: 'opus', effort: 'low' } });
    // Only the model, or only the effort, of the execute row: it is merged first.
    expect(
      followUpForm(following({ run: { executeModel: 'claude-sonnet-5-5', reviewEffort: 'low' } })).review.own,
    ).toEqual({
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
    // Another agent without a model has none.
    expect(followUpForm(following({ run: { reviewAgent: 'codex' } })).review.own).toEqual({
      agent: 'codex',
      model: '',
      effort: null,
    });
  });

  it('改初始会话的模型不影响执行一行', () => {
    const before = followUpForm(
      issue({ run: { executeAgent: 'codex', executeModel: 'gpt-6', executeEffort: 'high' } }).run,
    );
    const after = followUpForm(
      issue({
        run: {
          agent: 'claude',
          model: 'claude-sonnet-5-5',
          executeAgent: 'codex',
          executeModel: 'gpt-6',
          executeEffort: 'high',
        },
      }).run,
    );
    expect(after.execute).toEqual(before.execute);
    expect(followUpForm(following({ run: { agent: 'codex', model: 'gpt-6' } })).execute).toEqual({ own: null });
  });
});

describe('表单发出的后续会话设置', () => {
  it('跟随：Agent、Provider、模型与 effort 都是 null，勾选照用户选的发出', () => {
    expect(followUpRequestBody(followUpForm())).toEqual({
      executeAgent: null,
      executeProvider: null,
      executeModel: null,
      executeEffort: null,
      autoReview: false,
      reviewAgent: null,
      reviewProvider: null,
      reviewModel: null,
      reviewEffort: null,
      verificationMode: 'auto',
      verificationAgent: null,
      verificationProvider: null,
      verificationModel: null,
      verificationEffort: null,
      mergeAgent: null,
      mergeProvider: null,
      mergeModel: null,
      mergeEffort: null,
      autoMerge: false,
    });
  });

  it('自动合并：勾上才发 true；存着的 Issue 打开着就带回表单', () => {
    expect(followUpRequestBody({ ...followUpForm(), merge: { own: null, autoMerge: true } }).autoMerge).toBe(true);
    expect(followUpForm(following({ run: { autoMerge: true } })).merge).toEqual({ own: null, autoMerge: true });
    expect(followUpForm(following({ run: { autoMerge: false } })).merge).toEqual({ own: null });
  });

  it('单独选：Agent、模型、effort 都写明；effort 选默认时写上模型的默认值', () => {
    const body = followUpRequestBody(
      {
        execute: { own: { ...GPT, effort: null } },
        review: { on: true, own: { ...GPT, effort: null } },
        verification: { on: true, own: SONNET },
        merge: { own: { ...GPT, effort: null } },
      },
      codex,
    );
    expect(body).toMatchObject({
      executeAgent: 'codex',
      executeModel: 'gpt-6',
      executeEffort: 'medium',
      autoReview: true,
      reviewAgent: 'codex',
      reviewModel: 'gpt-6',
      reviewEffort: 'medium',
      verificationAgent: 'claude',
      verificationModel: 'claude-sonnet-5-5',
      verificationEffort: 'low',
      mergeAgent: 'codex',
      mergeModel: 'gpt-6',
      mergeEffort: 'medium',
    });
    // Not known yet, or a model without a default: left as chosen.
    expect(
      followUpRequestBody({ ...followUpForm(), execute: { own: { ...GPT, effort: null } } }).executeEffort,
    ).toBeNull();
  });

  it('没勾选的行，选的配置照样发出，下次勾上还在', () => {
    expect(followUpRequestBody({ ...followUpForm(), review: { on: false, own: GPT } })).toMatchObject({
      autoReview: false,
      reviewAgent: 'codex',
      reviewModel: 'gpt-6',
      reviewEffort: 'high',
    });
  });

  it('不发初始会话的配置：那三项由表单的初始会话一组发', () => {
    const body = followUpRequestBody(followUpForm(issue().run));
    expect(body).not.toHaveProperty('agent');
    expect(body).not.toHaveProperty('model');
    expect(body).not.toHaveProperty('effort');
  });
});

describe('执行一行跟随时用什么', () => {
  it('提示词页给执行选了默认就是它', () => {
    expect(followCurrent('execute', null, { ...NONE, execute: GPT })).toEqual(GPT);
  });

  it('没选：内置默认，最新的 Opus · xhigh；不看初始会话', () => {
    expect(BUILT_IN_EXECUTION).toEqual({ agent: 'claude', model: 'opus', effort: 'xhigh' });
    expect(followCurrent('execute', SONNET, NONE)).toEqual(BUILT_IN_EXECUTION);
  });

  it('内置默认在设备上是哪个模型：现在最新的 Opus，没有 xhigh 取最高一档；设备还没读到时原样', () => {
    expect(builtInExecution(claudeWithoutXhigh)).toEqual({ agent: 'claude', model: 'claude-opus-5-5', effort: 'high' });
    expect(builtInExecution(undefined)).toEqual(BUILT_IN_EXECUTION);
    expect(followCurrent('execute', null, NONE, claudeWithoutXhigh)).toMatchObject({ model: 'claude-opus-5-5', effort: 'high' });
  });

  it('提示词页的默认还没读到时不知道', () => {
    expect(followCurrent('execute', null, undefined)).toBeNull();
  });

  it('执行一行实际用的：单独选的，否则跟随的结果', () => {
    expect(executeCurrent(SONNET, undefined)).toEqual(SONNET);
    expect(executeCurrent(null, { ...NONE, execute: GPT })).toEqual(GPT);
    expect(executeCurrent(null, NONE)).toEqual(BUILT_IN_EXECUTION);
    expect(executeCurrent(null, undefined)).toBeNull();
  });

  it('执行 plan 的弹层、新建会话的默认 executeSelection：照 Issue 的执行一行，不是初始会话的配置', () => {
    const own = issue({
      run: {
        agent: 'claude',
        model: 'claude-sonnet-5-5',
        executeAgent: 'codex',
        executeModel: 'gpt-6',
        executeEffort: 'high',
      },
    });
    expect(executeSelection(own.run, undefined)).toEqual(GPT);
    expect(executeSelection(following({ run: { agent: 'codex', model: 'gpt-6' } }), NONE)).toEqual(BUILT_IN_EXECUTION);
    expect(executeSelection(following(), { ...NONE, execute: SONNET })).toEqual(SONNET);
    expect(executeSelection(following(), undefined)).toBeNull();
  });
});

describe('其余几行跟随时用什么', () => {
  const saved: FollowUpAgentSettings = { execute: null, review: GPT, verification: null, merge: SONNET };

  it('提示词页有默认就是它，没有（与执行相同）就是执行一行实际用的；还没读到时不知道', () => {
    expect(followCurrent('review', EXECUTION, saved)).toEqual(GPT);
    expect(followCurrent('verification', EXECUTION, saved)).toEqual(EXECUTION);
    expect(followCurrent('review', EXECUTION, undefined)).toBeNull();
  });

  it('合并也一样：提示词页的合并默认，没有就和执行相同', () => {
    expect(followCurrent('merge', EXECUTION, saved)).toEqual(SONNET);
    expect(followCurrent('merge', EXECUTION, { ...saved, merge: null })).toEqual(EXECUTION);
    expect(followCurrent('merge', EXECUTION, undefined)).toBeNull();
  });

  it('提示词页保存的 effort 缺省时是 null', () => {
    expect(followCurrent('review', EXECUTION, { ...NONE, review: { agent: 'codex', model: 'gpt-6' } })).toEqual({
      agent: 'codex',
      model: 'gpt-6',
      effort: null,
    });
  });
});

describe('启动前检查哪些配置', () => {
  const form = {
    execute: { own: null },
    review: { on: true, own: GPT },
    verification: { on: true, own: null },
    merge: { own: null },
  };
  const initial = { selection: SONNET, planMode: true };

  it('初始会话（规划时带 plan mode）和执行一行总是查；勾选的行查它实际用的配置；没勾选的不查', () => {
    expect(rowsToCheck(form, { ...NONE, verification: EXECUTION }, { worktree: false, initial })).toEqual([
      { row: '初始会话', selection: SONNET, planMode: true },
      { row: '执行', selection: BUILT_IN_EXECUTION, planMode: false },
      { row: 'Code Review', selection: GPT, planMode: false },
      { row: '验证', selection: EXECUTION, planMode: false },
    ]);
    expect(
      rowsToCheck({ ...form, execute: { own: GPT }, review: { on: false, own: GPT } }, NONE, { worktree: false }).map(
        ({ row, selection }) => [row, selection],
      ),
    ).toEqual([
      ['执行', GPT],
      ['验证', GPT],
    ]);
  });

  it('跟随的行在提示词页的默认读到之前不查：读到了才知道用什么；单独选的照查', () => {
    expect(rowsToCheck(form, undefined, { worktree: true, initial }).map((r) => r.row)).toEqual([
      '初始会话',
      'Code Review',
    ]);
    expect(rowsToCheck({ ...form, execute: { own: GPT } }, undefined, { worktree: false }).map((r) => r.row)).toEqual([
      '执行',
      'Code Review',
    ]);
  });

  it('执行一行跟随内置默认时，模型和 effort 按设备上的取', () => {
    expect(rowsToCheck(form, NONE, { worktree: false, entries: claudeWithoutXhigh })[0]).toEqual({
      row: '执行',
      selection: { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' },
      planMode: false,
    });
  });

  it('合并一行跟着工作区：独立工作区才查，单独选的用它，跟随的用提示词页的默认，没有就是执行一行用的', () => {
    expect(rowsToCheck({ ...form, merge: { own: GPT } }, NONE, { worktree: true }).at(-1)).toMatchObject({
      row: '合并',
      selection: GPT,
    });
    expect(rowsToCheck(form, { ...NONE, merge: SONNET }, { worktree: true }).at(-1)).toMatchObject({
      row: '合并',
      selection: SONNET,
    });
    expect(rowsToCheck({ ...form, execute: { own: SONNET } }, NONE, { worktree: true }).at(-1)).toMatchObject({
      row: '合并',
      selection: SONNET,
    });
    // Main workspace: the row is greyed out, its choice kept but not checked.
    expect(rowsToCheck({ ...form, merge: { own: GPT } }, NONE, { worktree: false }).map((r) => r.row)).not.toContain(
      '合并',
    );
  });
});

describe('每一行下面的摘要', () => {
  it('勾上、单独选的：写它的配置', () => {
    expect(rowSummary('review', { on: true, own: GPT, current: GPT })).toBe('Codex · gpt-6 · high');
  });

  it('勾上、跟随的：跟随提示词页 · 当前实际的配置；还没读到时写读取中', () => {
    expect(rowSummary('execute', { on: true, own: null, current: BUILT_IN_EXECUTION })).toBe(
      '跟随提示词页 · Claude 订阅 · 最新的 Opus · xhigh',
    );
    expect(rowSummary('verification', { on: true, own: null, current: null })).toBe('跟随提示词页 · 读取中…');
  });

  it('没勾：写不开会怎样，不写配置', () => {
    expect(rowSummary('review', { on: false, own: GPT, current: GPT })).toBe('不开。勾上后做完先审查改动，交一份报告');
    expect(rowSummary('verification', { on: false, own: null, current: null })).toBe('不验证。开发完成后等你自己看');
    expect(rowSummary('merge', { on: false, own: null, current: null })).toBe('主分支的 Issue 不用合并');
  });
});

describe('Issue 信息里的后续会话设置', () => {
  it('执行总是开着：单独选的，或跟随提示词页（own 为 null）', () => {
    expect(followUpSetting(following()).execute).toEqual({ own: null });
    expect(
      followUpSetting(issue({ run: { executeAgent: 'codex', executeModel: 'gpt-6', executeEffort: 'high' } }).run)
        .execute,
    ).toEqual({ own: GPT });
  });

  it('Code Review、验证：没勾选，或者勾选了，跟随提示词页或单独选的（逐项为 null 时按 Server 和执行一行合并）', () => {
    expect(followUpSetting(issue().run)).toMatchObject({ review: null, verification: null });
    expect(followUpSetting(issue({ run: { verificationMode: 'auto' } }).run).verification).toEqual({ own: null });
    // Another agent or model does not take the execute row's effort: the model's default.
    expect(
      followUpSetting(
        issue({
          run: {
            executeAgent: 'claude',
            executeModel: 'claude-opus-5-5',
            executeEffort: 'high',
            autoReview: true,
            reviewAgent: 'codex',
            reviewModel: 'gpt-6',
          },
        }).run,
      ).review,
    ).toEqual({ own: { agent: 'codex', model: 'gpt-6', effort: null } });
    // The same agent and model as the execute row still do not take its effort: null is the model's
    // default, as the server resolves it.
    expect(
      followUpSetting(
        issue({
          run: {
            executeAgent: 'claude',
            executeModel: 'claude-opus-5-5',
            executeEffort: 'high',
            autoReview: true,
            reviewAgent: 'claude',
            reviewModel: 'claude-opus-5-5',
          },
        }).run,
      ).review,
    ).toEqual({ own: { agent: 'claude', model: 'claude-opus-5-5', effort: null } });
    // The execute row following: its base is the prompts page's default for it.
    expect(
      followUpSetting(following({ run: { autoReview: true, reviewEffort: 'low' } }), { ...NONE, execute: GPT }).review,
    ).toEqual({ own: { ...GPT, effort: 'low' } });
    // Only the effort chosen: the execute row's agent and model.
    expect(
      followUpSetting(
        issue({
          run: {
            agent: 'codex',
            model: 'gpt-6',
            executeAgent: 'claude',
            executeModel: 'claude-opus-5-5',
            executeEffort: 'high',
            verificationMode: 'auto',
            verificationEffort: 'low',
          },
        }).run,
      ).verification,
    ).toEqual({ own: { agent: 'claude', model: 'claude-opus-5-5', effort: 'low' } });
  });
});

describe('提示词页的默认配置', () => {
  it('草稿与保存的不同才算改过；跟随是 null', () => {
    expect(followUpEdited(null, null)).toBe(false);
    expect(followUpEdited(null, GPT)).toBe(true);
    expect(followUpEdited(GPT, null)).toBe(true);
    expect(followUpEdited({ agent: 'codex', model: 'gpt-6' }, { ...GPT, effort: null })).toBe(false);
    expect(followUpEdited(GPT, { ...GPT })).toBe(false);
    expect(followUpEdited(GPT, { ...GPT, effort: 'low' })).toBe(true);
  });

  it('列表上写的默认 Agent：执行没选是最新的 Opus，其余没选是与执行相同；选了写 Agent · 模型 · effort', () => {
    expect(followUpDefaultText(null, 'execute')).toBe('最新的 Opus');
    expect(followUpDefaultText(null, 'review')).toBe('与执行相同');
    expect(followUpDefaultText(null, 'merge')).toBe('与执行相同');
    expect(followUpDefaultText(GPT, 'execute')).toBe('Codex · gpt-6 · high');
  });
});
