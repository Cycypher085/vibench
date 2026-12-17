import { describe, expect, it } from 'vitest';
import type { Issue } from '../src/lib/api/types.ts';
import { defaultCategories, issue, session, PROJECT_ID, worktree } from '../src/storybook/fixtures.ts';
import {
  acceptLabel,
  acceptPending,
  cardWorkflowState,
  asksFirst,
  changeInput,
  displayStatus,
  refusedStep,
  confirmWords,
  inToMerge,
  verdictOutcome,
  workflowOptions,
  workflowStateOf,
} from '../src/lib/workflow-state.ts';
import { tabOf } from '../src/lib/workbench.ts';
import { indicationOf } from '../src/components/issue-state.tsx';
import type { IssueChanges } from '../src/storybook/issue-changes.ts';

const categories = defaultCategories(PROJECT_ID);
const selectable = (held: ReturnType<typeof issue>) =>
  workflowOptions(held, categories)
    .filter((o) => o.action)
    .map((o) => o.action);
describe('工作流状态', () => {
  it('草稿按类别取状态，显示名取项目类别', () => {
    const draft = issue({ run: { status: 'draft', session: null } });
    expect(workflowStateOf(draft, categories).type).toBe('backlog');
    expect(
      workflowStateOf(
        draft,
        categories.map((c) => ({ ...c, name: '自定' })),
      ).name,
    ).toBe('自定');
    expect(selectable(draft)).toEqual(['move_todo', 'start', 'accept', 'cancel']);
    expect(selectable({ ...draft, description: ' ' })).not.toContain('start');
  });
  it('运行状况只归到 In Progress，验证待确认归到 In Review', () => {
    for (const status of ['running', 'error', 'usage_limited', 'future']) {
      const held = issue({ run: { status } });
      expect(workflowStateOf(held, categories).type).toBe('in_progress');
      expect(selectable(held)).toEqual(['accept', 'cancel']);
    }
    expect(workflowStateOf(issue({ run: { status: 'pending_acceptance' } }), categories).type).toBe('in_review');
  });
  it('结束记录只能重新打开：有会话回进行中，没有会话回 Backlog', () => {
    for (const status of ['done', 'cancelled']) {
      expect(selectable(issue({ run: { status, session: session() } }))).toEqual(['reopen']);
      const never = issue({ run: { status, session: null } });
      expect(selectable(never)).toEqual(['reopen']);
      expect(workflowOptions(never, categories).find((o) => o.action === 'reopen')?.type).toBe('backlog');
    }
    expect(workflowStateOf(issue({ run: { status: 'cancelled' } }), categories)).toMatchObject({
      name: 'Cancelled',
      tone: 'faint',
    });
  });
  it('worktree 目录不见了（KI-118）：Done 不能选，说明写原因；取消照常；目录回来后照常', () => {
    const held = (state: string, recycledAt: string | null = null) =>
      issue({ run: { workspace: 'worktree', worktree: worktree({ state, recycledAt }) } });
    const done = (h: Issue) => workflowOptions(h, categories).find((o) => o.type === 'done')?.description;
    expect(selectable(held('missing'))).toEqual(['cancel']);
    expect(selectable(held('missing', '2026-10-22T10:00:00.000Z'))).toEqual(['cancel']);
    expect(done(held('missing'))).toBe('worktree 的目录不在了。手动恢复之后点「重新检查」');
    expect(done(held('missing', '2026-10-22T10:00:00.000Z'))).toBe(
      '重新打开后 worktree 还没建回来，等它建好，或者在 worktree 卡片上重建',
    );
    expect(selectable(held('active'))).toEqual(['accept', 'cancel']);
  });
  it('先问再发：启动和取消总要确认；确认通过、完成、重新打开只在要打断 Agent 时确认', () => {
    expect(asksFirst('start', false)).toBe(true);
    expect(asksFirst('cancel', false)).toBe(true);
    expect(asksFirst('accept', false)).toBe(false);
    expect(asksFirst('reopen', false)).toBe(false);
    expect(asksFirst('accept', true)).toBe(true);
  });

  it('结束 Issue 的叫法按状态：In Review 是确认通过，草稿是标记为完成，其余都是完成', () => {
    expect(acceptLabel(issue({ run: { status: 'pending_acceptance' } }))).toBe('确认通过');
    expect(acceptLabel(issue({ run: { status: 'draft', session: null } }))).toBe('标记为完成');
    for (const status of ['running', 'needs_attention', 'error', 'usage_limited', 'waiting', 'future'])
      expect(acceptLabel(issue({ run: { status } })), status).toBe('完成');
    // A merge's verdict passes through pending_acceptance: still To Merge, still 完成.
    expect(acceptLabel(issue({ run: { workspace: 'worktree', status: 'pending_acceptance', toMergeAt: '2026-11-09T03:00:00.000Z' } }))).toBe('完成');
    expect(acceptPending(issue({ run: { status: 'pending_acceptance' } }))).toBe('确认中…');
    for (const status of ['running', 'draft', 'pending_merge']) expect(acceptPending(issue({ run: { status } })), status).toBe('完成中…');
  });

  it('Done 的说明：In Review 是确认通过，其余进行中的是不经验证', () => {
    const done = (held: Issue) => workflowOptions(held, categories).find((o) => o.type === 'done')?.description;
    expect(done(issue({ run: { status: 'pending_acceptance' } }))).toBe('确认通过，结束 Issue');
    expect(done(issue({ run: { status: 'pending_acceptance', workspace: 'worktree' } }))).toBe('确认通过，有待合并的工作就进入 To Merge 等待合并，没有就直接完成');
    for (const status of ['running', 'needs_attention', 'error']) {
      expect(done(issue({ run: { status } })), status).toBe('直接结束 Issue');
      expect(done(issue({ run: { status, workspace: 'worktree' } })), status).toBe('有待合并的工作就进入 To Merge 等待合并，没有就直接完成');
    }
  });

  // KI-137: the verdict card says what its 确认通过 (or 完成) does, as the Done option says it. The server looks
  // at git when it is clicked: with nothing left to merge a worktree issue ends right away.
  it('验证结论卡片按钮的去向：主分支结束 Issue，worktree 有待合并的工作才进 To Merge，已合并的结束；Issue 已关只动执行', () => {
    const verdict = (reason: string, run: Partial<Issue['run']> = {}, state: Issue['state'] = 'open') =>
      verdictOutcome(
        issue({
          state,
          run: { status: 'pending_acceptance', attention: { reason, since: '2026-11-09T03:00:00.000Z', note: null, reportId: null }, ...run },
        }),
      );
    const merged = { workspace: 'worktree' as const, toMergeAt: '2026-11-09T02:00:00.000Z' };
    for (const reason of ['verification_passed', 'verification_needs_user']) {
      expect(verdict(reason), reason).toBe('结束这个 Issue');
      expect(verdict(reason, { workspace: 'worktree' }), reason).toBe('有待合并的工作就进入 To Merge 等待合并，没有就直接完成');
      expect(verdict(reason, { workspace: 'worktree' }, 'done'), reason).toBe('有待合并的改动就进 To Merge，否则结束执行。Issue 状态不变');
      expect(verdict(reason, {}, 'done'), reason).toBe('只结束执行，Issue 状态不变');
    }
    // A merge session's verification: the work is merged already, 完成 ends it.
    expect(verdict('merge_needs_user', merged)).toBe('结束这个 Issue');
    expect(verdict('merge_needs_user', merged, 'done')).toBe('只结束执行，Issue 状态不变');
  });

  it('确认：In Review 问确认通过了吗，进行中的问完成吗，打断时按钮是打断并完成', () => {
    expect(confirmWords('accept', issue({ run: { status: 'pending_acceptance' } }), { interrupt: true })).toMatchObject({
      title: '确认这个 Issue 通过？',
      button: '打断并确认通过',
    });
    expect(confirmWords('accept', issue())).toEqual({
      title: '完成这个 Issue？',
      description: '结束 Issue 和仍在的会话，记录照常可以读。',
      button: '完成',
    });
    expect(confirmWords('accept', issue(), { interrupt: true })).toEqual({
      title: '完成这个 Issue？',
      description: 'Agent 正在工作，会先打断并结束会话，记录照常可以读。',
      button: '打断并完成',
    });
  });

  it('确认说清草稿完成、打断和未合并的后果', () => {
    expect(confirmWords('accept', issue({ run: { status: 'draft', session: null } })).button).toBe('标记为完成');
    expect(confirmWords('cancel', issue(), { interrupt: true }).button).toBe('打断并取消 Issue');
    expect(confirmWords('cancel', issue(), { unmerged: '2 个提交' }).description).toContain('任务分支');
  });
});

describe('搁置和评论', () => {
  it('搁置也先确认；搁置和取消带评论框，别的不带', () => {
    expect(asksFirst('shelve', false)).toBe(true);
    expect(confirmWords('shelve', issue())).toMatchObject({ title: '搁置这个 Issue？', button: '搁置' });
    expect(confirmWords('shelve', issue()).description).toContain('待你处理');
    expect(confirmWords('cancel', issue()).comment).toEqual({
      label: '评论 · 可不填',
      hint: '记在这个 Issue 的动态里，Agent 用命令行也能读到',
      placeholder: '为什么取消？',
    });
    expect(confirmWords('shelve', issue()).comment?.placeholder).toBe('为什么搁置？');
    for (const action of ['start', 'accept', 'reopen'] as const) {
      expect(confirmWords(action, issue()).comment).toBeUndefined();
    }
  });
  it('打断、没合并这两步评论框仍在', () => {
    expect(confirmWords('cancel', issue(), { interrupt: true }).comment).toBeDefined();
    expect(confirmWords('cancel', issue(), { unmerged: '2 个提交' }).comment).toBeDefined();
  });

  const step = { interrupt: false, acknowledgeUnmerged: false };
  it('请求正文：评论原样带上，留空或只有空白不带', () => {
    expect(changeInput({ ...step, action: 'cancel', comment: '' })).toEqual({});
    expect(changeInput({ ...step, action: 'cancel', comment: ' \n' })).toEqual({});
    expect(changeInput({ ...step, action: 'cancel', comment: '  为什么\n', interrupt: true })).toEqual({
      interrupt: true,
      comment: '  为什么\n',
    });
    expect(changeInput({ ...step, action: 'cancel', comment: 'x', acknowledgeUnmerged: true })).toEqual({
      acknowledgeUnmerged: true,
      comment: 'x',
    });
    expect(changeInput({ ...step, action: 'shelve', comment: '先放着' })).toEqual({ comment: '先放着' });
  });
  it('确认通过不带评论', () => {
    expect(changeInput({ ...step, action: 'accept', comment: '写了也不发', interrupt: true })).toEqual({
      interrupt: true,
    });
  });
  it('超长的评论不带（按钮本来就不可用）', () => {
    expect(changeInput({ ...step, action: 'cancel', comment: '字'.repeat(8193) })).toEqual({});
  });

  it('被拒绝之后的下一步：评论原样留着', () => {
    const change = { ...step, action: 'cancel' as const, comment: '  原样\n' };
    expect(refusedStep(change, 'issue_busy', '')).toEqual({ ...change, interrupt: true, unmerged: undefined });
    expect(refusedStep(change, 'worktree_unmerged', '2 个提交')).toEqual({ ...change, unmerged: '2 个提交' });
  });
  it('已经走过这一步、或别的错误：没有下一步', () => {
    const change = { ...step, action: 'cancel' as const, comment: 'x' };
    expect(refusedStep({ ...change, interrupt: true }, 'issue_busy', '')).toBeUndefined();
    expect(refusedStep({ ...change, acknowledgeUnmerged: true }, 'worktree_unmerged', '')).toBeUndefined();
    expect(refusedStep(change, 'issue_not_waiting', '')).toBeUndefined();
    expect(refusedStep({ ...change, action: 'shelve' }, 'issue_not_waiting', '')).toBeUndefined();
  });
});

describe('To Merge', () => {
  // A project's categories since To Merge (the server's DEFAULT_CATEGORIES): between In Review and Done.
  const merging = [
    ...categories.filter((c) => c.type !== 'done' && c.type !== 'to_merge'),
    {
      id: `cat_${PROJECT_ID}_to_merge`,
      projectId: PROJECT_ID,
      name: 'To Merge',
      type: 'to_merge',
      description: '等着合回目标分支。',
      position: 4,
    },
    { ...categories.find((c) => c.type === 'done')!, position: 5 },
  ];
  /** A worktree issue accepted by the user, waiting for Merge. */
  const waiting = (fields: IssueChanges = {}) =>
    issue({ ...fields, run: { workspace: 'worktree', status: 'pending_merge', toMergeAt: '2026-11-09T03:00:00.000Z', ...fields.run } });

  it('有标记、没结束：To Merge 是 ink 牌，合并期间运行、出错、等额度也是；结束了看结束', () => {
    for (const status of ['pending_merge', 'running', 'error', 'usage_limited']) {
      expect(workflowStateOf(waiting({ run: { status } }), merging), status).toEqual({ type: 'to_merge', name: 'To Merge', tone: 'ink' });
      expect(inToMerge(waiting({ run: { status } })), status).toBe(true);
    }
    // As the server puts it: pending_merge is To Merge by itself.
    expect(workflowStateOf(issue({ run: { status: 'pending_merge' } }), merging).type).toBe('to_merge');
    // Categories without one (not read yet): the type's name.
    expect(workflowStateOf(waiting(), categories).name).toBe('To Merge');
    for (const status of ['done', 'cancelled']) {
      expect(workflowStateOf(waiting({ run: { status } }), merging).type).toBe(status);
      expect(inToMerge(waiting({ run: { status } }))).toBe(false);
    }
    expect(inToMerge(issue({ run: { workspace: 'worktree', status: 'pending_acceptance' } }))).toBe(false);
  });

  it('选项：排在 In Review 和 Done 之间，和 In Review 一样不能直接选', () => {
    const options = workflowOptions(issue({ run: { workspace: 'worktree' } }), merging);
    expect(options.map((o) => o.type)).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge', 'done', 'cancelled']);
    const toMerge = options.find((o) => o.type === 'to_merge');
    expect(toMerge).toMatchObject({ name: 'To Merge', tone: 'ink', current: false, description: 'worktree Issue 确认通过或完成后进入' });
    expect(toMerge?.action).toBeUndefined();
    expect(workflowOptions(waiting(), merging).find((o) => o.type === 'to_merge')).toMatchObject({
      current: true,
      description: '当前工作流状态',
    });
    expect(selectable(waiting())).toEqual(['accept', 'cancel']);
    // Categories without To Merge: still listed, where the server puts it.
    expect(workflowOptions(issue(), categories).map((o) => o.type)).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge', 'done', 'cancelled']);
  });

  it('Done 的说明：worktree Issue 有待合并的工作才进入 To Merge，已在 To Merge 是不经合并直接结束，草稿照旧', () => {
    const done = (held: Issue) => workflowOptions(held, merging).find((o) => o.type === 'done')?.description;
    for (const status of ['running', 'error'])
      expect(done(issue({ run: { workspace: 'worktree', status } })), status).toBe('有待合并的工作就进入 To Merge 等待合并，没有就直接完成');
    expect(done(issue({ run: { workspace: 'worktree', status: 'pending_acceptance' } }))).toBe('确认通过，有待合并的工作就进入 To Merge 等待合并，没有就直接完成');
    expect(done(waiting())).toBe('不经合并，直接结束 Issue');
    expect(done(waiting({ run: { status: 'running' } }))).toBe('不经合并，直接结束 Issue');
    expect(done(waiting({ run: { status: 'pending_acceptance' } }))).toBe('不经合并，直接结束 Issue');
    expect(done(issue({ run: { workspace: 'main' } }))).toBe('直接结束 Issue');
    expect(done(issue({ run: { workspace: 'worktree', status: 'draft', session: null } }))).toBe('结束草稿，记为完成');
  });

  it('确认：worktree Issue 写明进 To Merge，叫法跟着状态；已在 To Merge 是结束 Issue、完成、继续完成', () => {
    const worktree = issue({ run: { workspace: 'worktree' } });
    expect(confirmWords('accept', worktree)).toEqual({
      title: '完成这个 Issue？',
      description: '进入 To Merge，点 Merge 合并，合并成功后自动完成；已经没有要合并的就直接完成。',
      button: '完成',
    });
    expect(confirmWords('accept', worktree, { interrupt: true })).toEqual({
      title: '完成这个 Issue？',
      description:
        'Agent 正在工作，会先打断再完成。进入 To Merge，点 Merge 合并，合并成功后自动完成；已经没有要合并的就直接完成。',
      button: '打断并完成',
    });
    const review = issue({ run: { workspace: 'worktree', status: 'pending_acceptance' } });
    expect(confirmWords('accept', review, { interrupt: true })).toEqual({
      title: '确认这个 Issue 通过？',
      description:
        'Agent 正在工作，会先打断再确认通过。进入 To Merge，点 Merge 合并，合并成功后自动完成；已经没有要合并的就直接完成。',
      button: '打断并确认通过',
    });
    expect(confirmWords('accept', waiting())).toEqual({
      title: '结束这个 Issue？',
      description: '结束 Issue 和仍在的会话，记录照常可以读。',
      button: '完成',
    });
    const unmerged = confirmWords('accept', waiting(), { unmerged: '任务分支上有 2 个提交没有合并' });
    expect(unmerged).toMatchObject({ title: '结束这个 Issue？', button: '继续完成' });
    expect(unmerged.description).toContain('没合并的任务分支会保留');
    expect(confirmWords('accept', waiting({ run: { status: 'running' } }), { interrupt: true }).button).toBe('打断并完成');
    // Main-workspace issues: by their state; cancelling as before.
    expect(confirmWords('accept', issue({ run: { status: 'pending_acceptance' } }))).toEqual({
      title: '确认这个 Issue 通过？',
      description: '结束 Issue 和仍在的会话，记录照常可以读。',
      button: '确认通过',
    });
    expect(confirmWords('cancel', worktree)).toMatchObject({ title: '取消这个 Issue？', button: '取消 Issue' });
  });

  it('Workbench 的卡片：状态和显示名从概况里的类别取，不另读项目的类别', () => {
    const draft = issue({ run: { status: 'draft', session: null } });
    expect(cardWorkflowState(draft, { name: '想法', type: 'backlog' })).toEqual({
      type: 'backlog',
      name: '想法',
      tone: 'faint',
    });
    expect(cardWorkflowState(draft, { name: '马上做', type: 'todo' })).toMatchObject({ type: 'todo', name: '马上做' });
    expect(cardWorkflowState(issue({ run: { status: 'done' } }), { name: '做完了', type: 'done' })).toEqual({
      type: 'done',
      name: '做完了',
      tone: 'ink',
    });
    // Cancelled has no category of its own: always the fixed name.
    expect(cardWorkflowState(issue({ run: { status: 'cancelled' } }), { name: '想法', type: 'backlog' })).toMatchObject({
      type: 'cancelled',
      name: 'Cancelled',
    });
    // The glance's category of another type than the state: the default name, not that category's.
    expect(cardWorkflowState(issue({ run: { status: 'pending_acceptance' } }), { name: '进行', type: 'in_progress' })).toMatchObject({
      type: 'in_review',
      name: 'In Review',
    });
  });

  it('结束 Issue 的按钮名：草稿是标记为完成，To Merge 里是完成，In Review 是确认通过', () => {
    expect(acceptLabel(issue({ run: { status: 'draft', session: null } }))).toBe('标记为完成');
    expect(acceptLabel(waiting())).toBe('完成');
    expect(acceptLabel(waiting({ run: { status: 'running' } }))).toBe('完成');
    expect(acceptLabel(issue({ run: { workspace: 'worktree', status: 'pending_acceptance' } }))).toBe('确认通过');
    expect(acceptLabel(issue({ run: { workspace: 'worktree', status: 'running' } }))).toBe('完成');
  });
});

// kb/plans/2026-12-09-deck/issue-decoupling.md 第 8 节「显示用的状态」：执行还在进行就照执行，没在进行就照
// Issue 的状态。Server 那份实现的测试列的是同一张表。
const DISPLAYED: Record<string, Record<'open' | 'done' | 'dropped', string>> = {
  draft: { open: 'draft', done: 'done', dropped: 'cancelled' },
  waiting: { open: 'waiting', done: 'waiting', dropped: 'waiting' },
  running: { open: 'running', done: 'running', dropped: 'running' },
  needs_attention: { open: 'needs_attention', done: 'needs_attention', dropped: 'needs_attention' },
  error: { open: 'error', done: 'error', dropped: 'error' },
  usage_limited: { open: 'usage_limited', done: 'usage_limited', dropped: 'usage_limited' },
  pending_acceptance: { open: 'pending_acceptance', done: 'pending_acceptance', dropped: 'pending_acceptance' },
  pending_merge: { open: 'pending_merge', done: 'pending_merge', dropped: 'pending_merge' },
  done: { open: 'draft', done: 'done', dropped: 'cancelled' },
  cancelled: { open: 'draft', done: 'done', dropped: 'cancelled' },
};

describe('显示用的状态：Issue 的状态和执行状态', () => {
  const combinations = Object.entries(DISPLAYED).flatMap(([status, byState]) =>
    Object.entries(byState).map(([state, shown]) => [status, state, shown] as const),
  );

  it('十种执行状态各配三个 Issue 状态，共 30 种', () => {
    expect(combinations).toHaveLength(30);
  });

  it.each(combinations)('执行 %s、Issue %s：显示 %s', (status, state, shown) => {
    expect(displayStatus({ state, run: { status } })).toBe(shown);
  });

  it('Web 不认识的值：执行状态当作在进行，Issue 状态照执行', () => {
    expect(displayStatus({ state: 'open', run: { status: 'paused' } })).toBe('paused');
    expect(displayStatus({ state: 'archived', run: { status: 'done' } })).toBe('done');
  });
});

describe('Issue 被外部关或重新打开（第 8 节）', () => {
  const NOW = Date.parse('2026-12-13T12:00:00.000Z');
  const closedAt = '2026-12-13T11:00:00.000Z';
  const backlog = categories.find((c) => c.type === 'backlog')!;
  const done = categories.find((c) => c.type === 'done')!;
  /** The issue as the server sends it once its own state was changed apart from its execution. */
  const changed = (held: Issue, state: 'open' | 'done' | 'dropped', categoryId: string, endedAt: string | null): Issue => ({
    ...held,
    state,
    endedAt,
    board: { categoryId },
  });

  it('U1 草稿被关：牌子和灯旁的字是 Done / Cancelled，只能重新打开（回到草稿），在「已结束」', () => {
    for (const [state, plate, text] of [['done', 'Done', '已完成'], ['dropped', 'Cancelled', '已取消']] as const) {
      const held = changed(issue({ run: { status: 'draft', session: null } }), state, done.id, closedAt);
      expect(held.run.endedAt).toBeNull();
      expect(workflowStateOf(held, categories).name).toBe(plate);
      expect(indicationOf(held)).toMatchObject({ tone: 'off', text });
      expect(selectable(held)).toEqual(['reopen']);
      expect(workflowOptions(held, categories).find((o) => o.action === 'reopen')).toMatchObject({
        type: 'backlog',
        description: '重新打开，回到草稿，可以编辑',
      });
      expect(tabOf(held, NOW)).toBe('ended');
    }
  });

  it('U3 Agent 在工作时被关：照执行显示 In Progress，可选操作照旧，在「工作中」', () => {
    const working = session({ busy: true });
    const open = issue({ run: { status: 'running', session: working, sessions: [working] } });
    const held = changed(open, 'done', open.board.categoryId, closedAt);
    expect(workflowStateOf(held, categories)).toEqual(workflowStateOf(open, categories));
    expect(workflowStateOf(held, categories).type).toBe('in_progress');
    expect(selectable(held)).toEqual(selectable(open));
    expect(selectable(held)).toEqual(['accept', 'cancel']);
    expect(tabOf(held, NOW)).toBe('working');
  });

  it('U10 执行结束后 Issue 被重新打开：牌子 Backlog，「重新打开」还能点，在「暂缓」', () => {
    const ended = issue({ endedAt: closedAt, run: { status: 'done' } });
    const held = changed(ended, 'open', backlog.id, null);
    expect(held.run.status).toBe('done');
    expect(workflowStateOf(held, categories).type).toBe('backlog');
    expect(selectable(held)).toEqual(['reopen']);
    expect(workflowOptions(held, categories).find((o) => o.action === 'reopen')).toMatchObject({
      type: 'in_progress',
      description: '重新打开，不启动 Agent',
    });
    expect(tabOf(held, NOW)).toBe('hold');
  });

  it('U11 已结束的 Issue 在 done 和 dropped 之间改：牌子跟着 Issue，仍只能重新打开，在「已结束」', () => {
    const cases = [
      ['done', 'dropped', 'Cancelled'],
      ['cancelled', 'done', 'Done'],
    ] as const;
    for (const [status, state, plate] of cases) {
      const held = changed(issue({ endedAt: '2026-12-12T09:00:00.000Z', run: { status } }), state, done.id, closedAt);
      expect(workflowStateOf(held, categories).name).toBe(plate);
      expect(selectable(held)).toEqual(['reopen']);
      expect(tabOf(held, NOW)).toBe('ended');
    }
  });
});
