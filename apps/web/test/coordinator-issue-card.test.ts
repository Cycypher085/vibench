import { describe, expect, it } from 'vitest';
import { issueCall, issueCallWords, issueTarget, workerCallLine } from '../src/lib/coordinator-issue-card.ts';
import { threadView, type ThreadEntry, toolLabel } from '../src/lib/coordinator-thread.ts';
import {
  refusedCall,
  routerCall,
  routerReply,
  userSays,
  workerTaskOp,
  workerWrite,
} from '../src/storybook/coordinator/build.ts';

// The Issue cards of the Thread (plan coordinator/issue-access PRD 5): the shapes are the Server's
// (summaries/ia-p3-server.md「交接」): a Router read keeps `returned`, a write `result`, a Worker's write
// its name first in `links`, a refused call no links.

const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 7, minute)).toISOString();

const read = (seq: number, n: number, byBatch: number | null = 1) =>
  routerCall(seq, at(1), byBatch, 'read_issue', { issue: n }, [`#${n}`], { read: true });
const readFile = (seq: number, n: number, path: string) =>
  routerCall(seq, at(1), 1, 'read_issue_file', { issue: n, path }, [`#${n}`], { read: true });
const listed = (seq: number) => routerCall(seq, at(1), 1, 'list_issues', {}, [], { read: true });
const commented = (seq: number, n: number) =>
  routerCall(seq, at(1), 1, 'comment_issue', { issue: n, text: '做完了' }, [`#${n}`], {
    result: `Commented on #${n}.`,
  });
const created = (seq: number, n: number) =>
  routerCall(seq, at(1), 1, 'create_issue', { title: 'T', description: 'D' }, [`#${n}`], {
    result: `Created #${n} (draft).`,
  });

describe('issueCall：哪些调用画成 Issue 卡片', () => {
  it('Router 成功的读、读材料、评论、建草稿各是一种，序号从 links 取', () => {
    expect(issueCall(read(2, 123))).toEqual({ kind: 'read', n: 123, path: null, worker: null });
    expect(issueCall(readFile(2, 123, 'plan/v1'))).toEqual({ kind: 'file', n: 123, path: 'plan/v1', worker: null });
    expect(issueCall(commented(2, 123))).toEqual({ kind: 'comment', text: '做完了', n: 123, path: null, worker: null });
    expect(issueCall(created(2, 130))).toEqual({ kind: 'create', n: 130, path: null, worker: null });
  });

  it('Worker 的写：名字在 links 第一位，序号是后面的 #N', () => {
    const comment = workerWrite(5, at(2), 'guide', 'comment_issue', { issue: 1, text: 'ok' }, 'Commented on #1.', [
      '#1',
    ]);
    const draft = workerWrite(
      6,
      at(2),
      'guide',
      'create_issue',
      { title: 'T', description: 'D' },
      'Created #2 (draft).',
      ['#2'],
    );
    expect(comment.links).toEqual(['guide', '#1']);
    expect(issueCall(comment)).toEqual({ kind: 'comment', text: 'ok', n: 1, path: null, worker: 'guide' });
    expect(issueCall(draft)).toEqual({ kind: 'create', n: 2, path: null, worker: 'guide' });
  });

  it('被拒的、列出 Issue 的、别的工具、内置工具都不是卡片', () => {
    const refused = refusedCall(2, at(1), 'router', 'comment_issue', { issue: 9, text: ' ' }, '这个项目没有 #9', 1);
    const refusedWorker = refusedCall(
      3,
      at(1),
      'guide',
      'create_issue',
      { title: 'T', description: '' },
      '描述不能为空',
    );
    // Even with a #N in its arguments or, against the Server's shape, in its links: refused is refused.
    expect(issueCall({ ...refused, links: ['#9'] } as ThreadEntry)).toBeNull();
    expect(issueCall(refusedWorker)).toBeNull();
    expect(issueCall(listed(4))).toBeNull();
    expect(issueCall(routerCall(5, at(1), 1, 'create_task', {}, ['T1']))).toBeNull();
    expect(issueCall(workerTaskOp(6, at(1), 'guide', 'create_task', ['T3']))).toBeNull();
    expect(issueCall(userSays(7, at(1), '看看 #123', 1))).toBeNull();
  });

  it('成功但 links 里没有 #N 的（不该有）不画成卡片', () => {
    expect(issueCall(routerCall(2, at(1), 1, 'read_issue', { issue: 5 }, [], { read: true }))).toBeNull();
  });

  it('读材料没有路径时按读 Issue 说', () => {
    const entry = routerCall(2, at(1), 1, 'read_issue_file', { issue: 7 }, ['#7'], { read: true });
    expect(issueCall(entry)).toEqual({ kind: 'read', n: 7, path: null, worker: null });
  });
});

describe('issueCallWords：卡片上的话', () => {
  it('四种说法', () => {
    expect(issueCallWords(issueCall(read(2, 123))!)).toBe('读了 #123');
    expect(issueCallWords(issueCall(readFile(2, 123, 'plan/v1'))!)).toBe('读了 #123 的 plan/v1');
    expect(issueCallWords(issueCall(commented(2, 123))!)).toBe('在 #123 留了评论');
    expect(issueCallWords(issueCall(created(2, 130))!)).toBe('建了 #130');
  });
});

describe('issueTarget：按序号在项目的 Issue 列表里找', () => {
  const issues = [
    { id: 'iss_a', number: 123, title: '全文搜索' },
    { id: 'iss_b', number: 130, title: '手机版的通知' },
  ];

  it('找到就有 ID 和标题，找不到说已删除，列表没读到时什么都不说', () => {
    expect(issueTarget(130, issues)).toEqual({ kind: 'found', id: 'iss_b', title: '手机版的通知' });
    expect(issueTarget(77, issues)).toEqual({ kind: 'gone' });
    expect(issueTarget(123, undefined)).toEqual({ kind: 'unknown' });
  });
});

describe('workerCallLine：和 Issue 操作一起显示的 Task 操作', () => {
  it('建 Task、不做 Task 带着 Task 编号，不带 Worker 名', () => {
    expect(workerCallLine(workerTaskOp(2, at(1), 'guide', 'create_task', ['T3', 'T4']))).toBe('建了 T3、T4');
    expect(workerCallLine(workerTaskOp(2, at(1), 'guide', 'drop_task', ['T3']))).toBe('不做 T3');
  });

  it('别的工具和被拒的不说「建了」', () => {
    expect(workerCallLine(refusedCall(2, at(1), 'guide', 'create_task', {}, 'no'))).toBeNull();
    expect(workerCallLine(workerWrite(3, at(1), 'guide', 'note', {}, 'ok', []))).toBeNull();
  });

  it('被拒的 Worker 调用在工具行上标出被拒', () => {
    expect(toolLabel(refusedCall(2, at(1), 'guide', 'create_issue', {}, '描述不能为空'))).toBe(
      'create_issue（被拒绝）',
    );
  });
});

describe('threadView：块里的 Issue 调用拆成独立的一行', () => {
  it('连续调用：卡片各成一行，列出 Issue 和被拒的留在工具行，顺序不变', () => {
    const [block] = threadView(
      [
        userSays(1, at(0), '看看 #123', 1),
        routerCall(2, at(1), 1, 'write_status', {}),
        listed(3),
        read(4, 123),
        readFile(5, 123, 'plan/v1'),
        refusedCall(6, at(1), 'router', 'comment_issue', { issue: 123, text: '' }, '评论不能只有空白', 1),
        commented(7, 123),
        created(8, 130),
        routerReply(9, at(2), 1, '读完了'),
      ],
      [{ n: 1, state: 'done' }],
    );
    if (block?.kind !== 'block') throw new Error('not a block');
    expect(
      block.actions.map((row) =>
        row.kind === 'tools' ? row.labels.join(' · ') : row.kind === 'issue' ? issueCallWords(row.call) : row.kind,
      ),
    ).toEqual([
      'write_status · list_issues',
      '读了 #123',
      '读了 #123 的 plan/v1',
      'comment_issue（被拒绝）',
      '在 #123 留了评论',
      '建了 #130',
    ]);
  });

  it('批外的 Router 调用和找不到回合的 Worker 写保留原位', () => {
    const outside = read(3, 77, null);
    const write = workerWrite(4, at(2), 'guide', 'comment_issue', { issue: 1, text: 'ok' }, 'Commented on #1.', ['#1']);
    const view = threadView(
      [userSays(1, at(0), '开始', 1), routerReply(2, at(1), 1, '好'), outside, write],
      [{ n: 1, state: 'done' }],
    );
    expect(view.slice(1)).toEqual([
      { kind: 'between', entry: outside },
      { kind: 'between', entry: write },
    ]);
  });
});
