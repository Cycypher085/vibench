import { describe, expect, it } from 'vitest';
import {
  clampWidth,
  mergeDock,
  readDock,
  restoreFollowUpDraft,
  seedDraft,
  draftSignature,
  isRewritten,
  uploadExpired,
  writeDock,
} from '../src/lib/form-dock.ts';
import type { IssueChoices } from '../src/lib/api/types.ts';
import { followUpForm, followUpRequestBody } from '../src/lib/follow-ups.ts';
import { issue } from './support/items.ts';

describe('钉住的 Issue 的浏览器记录', () => {
  it('逐项恢复字段，丢弃没有身份的条目，接力行各自回到默认', () => {
    const saved = readDock(
      JSON.stringify({
        width: 'bad',
        entries: [
          {
            id: 'new-1',
            projectId: 'p',
            view: 'form',
            updatedAt: 3,
            form: {
              input: { title: '  标题  ', planMode: 'bad' },
              followUps: { review: { on: true, own: null }, verification: 'bad' },
            },
          },
          { id: 'broken', view: 'detail', updatedAt: 4 },
        ],
      }),
    );
    expect(saved.width).toBe(480);
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0]!.form?.input).toMatchObject({ title: '  标题  ', planMode: false });
    expect(saved.entries[0]!.form?.followUps).toEqual({
      execute: { own: null },
      review: { on: true, own: null },
      verification: { on: true, own: null },
      merge: { own: null },
    });
    expect(readDock('{').entries).toEqual([]);
  });
  it('合并一行之前存的草稿：合并读成跟随提示词页，没动过的仍算没有修改；读不懂的合并一行也回到跟随', () => {
    // The opening of a new issue's draft as the version before the merge row signed it.
    const opening =
      '[{"dependsOn":[],"description":"","extraRequirements":"","planMode":false,"title":"","workspace":"main"},' +
      '{"verification":{"on":true,"own":null},"review":{"on":false,"own":null}},null,[]]';
    const old = {
      input: { title: '', description: '', extraRequirements: '', workspace: 'main', planMode: false, dependsOn: [] },
      followUps: { review: { on: false, own: null }, verification: { on: true, own: null } },
      override: null,
      attachments: [],
      opening,
      base: null,
      body: 'issue',
      startError: null,
    };
    const stored = (form: object) =>
      readDock(JSON.stringify({ entries: [{ id: 'old', projectId: 'p', view: 'form', updatedAt: 1, form }] })).entries[0]!.form!;
    const restored = stored(old);
    expect(restored.followUps.merge).toEqual({ own: null });
    expect(isRewritten(restored)).toBe(false);
    const picked = { agent: 'codex' as const, model: 'gpt-6', effort: null };
    expect(isRewritten({ ...restored, followUps: { ...restored.followUps, merge: { own: picked } } })).toBe(true);
    expect(stored({ ...old, followUps: { ...old.followUps, merge: 'bad' } }).followUps).toEqual({
      ...old.followUps,
      execute: { own: null },
      merge: { own: null },
    });
    // A draft of now keeps the merge row it chose.
    const chosen = { ...seedDraft(), followUps: { ...seedDraft().followUps, merge: { own: picked } } };
    expect(stored(chosen).followUps.merge).toEqual({ own: picked });
  });
  it('新 Issue 的草稿：初始会话是规划，plan mode、设计 skill 开着，执行一行跟随提示词页', () => {
    const draft = seedDraft();
    expect(draft.input).toMatchObject({ initialKind: 'planning', planMode: true, designSkills: true });
    expect(draft.followUps.execute).toEqual({ own: null });
  });

  it('已有 Issue 的草稿：照它存的初始会话和执行一行', () => {
    const draft = seedDraft(
      issue({
        run: {
          initialKind: 'design',
          designSkills: false,
          planMode: false,
          executeAgent: 'codex',
          executeModel: 'gpt-6',
          executeEffort: null,
        },
      }),
    );
    expect(draft.input).toMatchObject({ initialKind: 'design', designSkills: false, planMode: false });
    expect(followUpRequestBody(draft.followUps)).toMatchObject({
      executeAgent: 'codex',
      executeModel: 'gpt-6',
      executeEffort: null,
      executeProvider: null,
    });
    expect(isRewritten(draft)).toBe(false);
  });

  it('初始会话之前存的草稿：照升级的规则读（plan mode 开是规划、关是默认，设计 skill 开，执行一行取原来的执行配置），没动过的仍算没有修改', () => {
    const stored = (form: object) =>
      readDock(JSON.stringify({ entries: [{ id: 'old', projectId: 'p', view: 'form', updatedAt: 1, form }] })).entries[0]!.form!;
    // A draft of an issue as the version before the initial session stored it, opened and not changed.
    const input = {
      title: '登录',
      description: '描述',
      extraRequirements: '',
      workspace: 'main',
      planMode: true,
      dependsOn: [],
      agent: 'codex',
      model: 'gpt-6',
      effort: 'high',
    };
    const followUps = { review: { on: false, own: null }, verification: { on: true, own: null } };
    // Signed as that version did: keys sorted, the merge row that follows left out.
    const sorted = (_key: string, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value;
    const opening = JSON.stringify([input, followUps, null, []], sorted);
    const old = { input, followUps, override: null, attachments: [], opening, base: '2026-11-01T00:00:00.000Z', body: 'issue', startError: null };
    const restored = stored(old);
    expect(restored.input).toMatchObject({ initialKind: 'planning', planMode: true, designSkills: true, agent: 'codex' });
    expect(restored.followUps.execute).toEqual({ own: { agent: 'codex', model: 'gpt-6', effort: 'high' } });
    expect(isRewritten(restored)).toBe(false);
    expect(isRewritten({ ...restored, input: { ...restored.input, initialKind: 'design' } })).toBe(true);
    // Plan mode off: the default kind.
    expect(stored({ ...old, input: { ...input, planMode: false } }).input.initialKind).toBe('default');
    // A kind it cannot read is read the same way.
    expect(stored({ ...old, input: { ...input, initialKind: 'bad', designSkills: 'bad' } }).input).toMatchObject({
      initialKind: 'planning',
      designSkills: true,
    });
  });

  it('现在存的草稿照它选的读回，执行一行也是', () => {
    const picked = { agent: 'codex' as const, model: 'gpt-6', effort: null };
    const draft = { ...seedDraft(), input: { ...seedDraft().input, initialKind: 'default' as const, designSkills: false } };
    const chosen = { ...draft, followUps: { ...draft.followUps, execute: { own: picked } } };
    const restored = readDock(
      writeDock({ entries: [{ id: 'a', projectId: 'p', view: 'form', form: chosen, updatedAt: 1 }], width: 480, tombstones: {} }),
    ).entries[0]!.form!;
    expect(restored.input).toMatchObject({ initialKind: 'default', designSkills: false, planMode: true });
    expect(restored.followUps.execute).toEqual({ own: picked });
    expect(isRewritten(restored)).toBe(true);
  });

  it('墓碑阻止旧标签页复活；正在展开的条目不受 storage 事件干扰', () => {
    const entry = { id: 'a', projectId: 'p', view: 'form' as const, updatedAt: 1, form: seedDraft() };
    const local = { entries: [entry], tombstones: {}, width: 480 };
    const remote = { entries: [{ ...entry, updatedAt: 2 }], tombstones: { a: 3 }, width: 600 };
    expect(mergeDock(local, remote).entries).toEqual([]);
    expect(mergeDock(local, remote, 'a').entries).toEqual([entry]);
    expect(mergeDock(remote, local).entries).toEqual([]);
  });

  it('浏览器重开保留接力的部分覆盖、未指定的 Provider 和自动合并', () => {
    const draft = seedDraft(
      issue({ run: { reviewAgent: null, reviewModel: 'claude-sonnet-5-5', reviewProvider: null, autoMerge: true } }),
    );
    const restored = readDock(
      writeDock({
        entries: [{ id: 'settings', projectId: 'p', view: 'form', form: draft, updatedAt: 1 }],
        width: 480,
        tombstones: {},
      }),
    ).entries[0]!.form!;
    expect(isRewritten(restored)).toBe(false);
    expect(followUpRequestBody(restored.followUps)).toMatchObject({
      reviewAgent: null,
      reviewModel: 'claude-sonnet-5-5',
      reviewProvider: null,
      autoMerge: true,
    });
  });

  it('旧浏览器草稿还原部分覆盖，保留已经改过的接力选择', () => {
    const saved = issue({
      run: {
        reviewAgent: null,
        reviewModel: 'claude-sonnet-5-5',
        reviewProvider: null,
        verificationAgent: null,
        verificationEffort: 'high',
        verificationProvider: null,
      },
    });
    const old = { ...seedDraft(saved), followUps: followUpForm(saved.run) };
    old.opening = draftSignature(old);
    const restored = restoreFollowUpDraft(old, saved);
    expect(isRewritten(restored)).toBe(false);
    expect(followUpRequestBody(restored.followUps)).toMatchObject({ reviewAgent: null, reviewProvider: null });

    const edited = {
      ...old,
      followUps: {
        ...old.followUps,
        verification: {
          on: true,
          own: { agent: 'claude', model: 'claude-opus-5-5', provider: 'api', effort: 'max' } as const,
        },
      },
    };
    const editedRestored = restoreFollowUpDraft(edited, saved);
    expect(isRewritten(editedRestored)).toBe(true);
    expect(followUpRequestBody(editedRestored.followUps)).toMatchObject({
      reviewProvider: null,
      verificationProvider: 'api',
    });
  });
  it('所有编辑字段都算修改；视口临时收窄不需要改记住的宽度', () => {
    const draft = seedDraft();
    expect(isRewritten(draft)).toBe(false);
    const { workspace, ...rest } = draft.input;
    const reordered = { ...draft, input: { workspace, ...rest } };
    expect(isRewritten(reordered)).toBe(false);
    const restored = readDock(
      writeDock({
        entries: [{ id: 'a', projectId: 'p', view: 'form', form: draft, updatedAt: 1 }],
        width: 480,
        tombstones: {},
      }),
    );
    expect(isRewritten(restored.entries[0]!.form!)).toBe(false);
    expect(isRewritten({ ...draft, input: { ...draft.input, planMode: false } })).toBe(true);
    expect(isRewritten({ ...draft, input: { ...draft.input, designSkills: false } })).toBe(true);
    expect(isRewritten({ ...draft, followUps: { ...draft.followUps, execute: { own: { agent: 'codex', model: 'gpt-6', effort: null } } } })).toBe(true);
    expect(clampWidth(800, 1024)).toBe(664);
    expect(clampWidth(480, 700)).toBe(340);
    expect(clampWidth(100, 1280)).toBe(420);
    expect(uploadExpired(Date.now() - 23 * 3600_000)).toBe(true);
    expect(uploadExpired(Date.now())).toBe(false);
  });
});

describe('新 Issue 从上次新建时的选择开始 seedDraft(undefined, choices)', () => {
  // 上次新建 Issue 的选择 (kb/docs/server-api.md「新建 Issue 的上次选择」): the initial session's
  // kind and switches, and the four follow-up rows. Its model is left unchosen: defaultExecution
  // takes the last one while the device can run it.
  const choices: IssueChoices = {
    initialKind: 'design',
    planMode: false,
    designSkills: false,
    agent: 'codex',
    provider: null,
    model: 'gpt-6.1-sol',
    effort: 'xhigh',
    executeAgent: 'claude',
    executeProvider: null,
    executeModel: 'claude-opus-5-5',
    executeEffort: 'max',
    autoReview: true,
    reviewAgent: 'codex',
    reviewProvider: null,
    reviewModel: 'gpt-6.1-sol',
    reviewEffort: 'high',
    verificationMode: 'off',
    verificationAgent: null,
    verificationProvider: null,
    verificationModel: null,
    verificationEffort: null,
    mergeAgent: 'claude',
    mergeProvider: null,
    mergeModel: 'claude-sonnet-5-5',
    mergeEffort: 'low',
  };

  it('初始会话的种类和两个开关、后续会话四行都按上次的，打开时不算改过', () => {
    const draft = seedDraft(undefined, choices);
    expect(draft.input).toMatchObject({ title: '', description: '', initialKind: 'design', planMode: false, designSkills: false });
    expect(draft.input.agent).toBeUndefined();
    expect(draft.followUps).toEqual({
      execute: {
        own: { agent: 'claude', model: 'claude-opus-5-5', effort: 'max' },
        stored: { agent: 'claude', model: 'claude-opus-5-5', effort: 'max', provider: null },
      },
      review: { on: true, own: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' } },
      verification: { on: false, own: null },
      merge: {
        own: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'low' },
        stored: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'low', provider: null },
      },
    });
    expect(draft.body).toBe('issue');
    expect(isRewritten(draft)).toBe(false);
  });

  it('还没有上次的选择：规划、plan mode 开、设计 skill 开、验证勾上、Code Review 不勾', () => {
    expect(seedDraft(undefined, null)).toEqual(seedDraft());
    expect(seedDraft().input).toMatchObject({ initialKind: 'planning', planMode: true, designSkills: true });
    expect(seedDraft().followUps).toEqual({
      execute: { own: null },
      review: { on: false, own: null },
      verification: { on: true, own: null },
      merge: { own: null },
    });
  });

  it('草稿和已启动的 Issue 按它自己存的，不看上次的选择', () => {
    const saved = issue({ run: { initialKind: 'default', planMode: false, autoReview: false } });
    expect(seedDraft(saved, choices)).toEqual(seedDraft(saved));
  });
});
