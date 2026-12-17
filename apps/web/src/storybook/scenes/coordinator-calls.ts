import type { ThreadEntry } from '@/lib/coordinator-thread.ts';
import {
  idle,
  questionGroup,
  routerCall,
  routerReply,
  systemEvent,
  userSays,
  worker,
  workerMessage,
  workerReply,
  workerTaskOp,
  working,
} from '../coordinator/build.ts';
import { type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
import { demoEnd, routerAt, VIBENCH } from '../coordinator/work-demo.ts';
import { coordinatorWorld } from './coordinators.ts';

// A busy Thread, after the 「Coordinator 机制优化」 of 2026-12-16 (kb/plans/2026-12-16-topbar-quota): every
// kind of call the Thread draws, in blocks, above a Worker's reply and between blocks, and everything that
// stays when the calls are folded. `earlier` puts that many blocks of four calls in front, for scrolling.

export const CALLS_ID = 'crd_calls';

const AT = '2026-12-16T09:40:00.000Z';

interface Drafted {
  entries: ThreadEntry[];
  blocks: { n: number; state: 'done' | 'processing' }[];
}

/** Adds blocks and entries with the next seq and block number. */
function drafting() {
  const draft: Drafted = { entries: [], blocks: [] };
  const add = (make: (seq: number) => ThreadEntry) => {
    const entry = make(draft.entries.length + 1);
    draft.entries.push(entry);
    return entry;
  };
  const block = (state: 'done' | 'processing', fill: (n: number) => void) => {
    const n = draft.blocks.length + 1;
    draft.blocks.push({ n, state });
    fill(n);
  };
  /** A Worker's entry in its first session, so that its writes go above the reply of the same turn. */
  const by = (name: string, turn: number, make: (seq: number) => ThreadEntry) =>
    add((seq) => ({ ...make(seq), session: { n: 1, id: `as_${name}`, who: name }, turn }) as ThreadEntry);
  return { draft, add, block, by };
}

export function callsCoordinator({ earlier = 0, ended = false } = {}): DemoCoordinator {
  const { draft, add, block, by } = drafting();
  for (let k = 1; k <= earlier; k += 1)
    block('done', (n) => {
      add((seq) => userSays(seq, AT, `早先的第 ${k} 件事`, n));
      add((seq) => routerCall(seq, AT, n, 'create_task', {}, [`T${k}`]));
      add((seq) => routerCall(seq, AT, n, 'message_worker', { name: 'test-lock-exec', message: `接着做第 ${k} 件` }));
      add((seq) => routerCall(seq, AT, n, 'set_task_status', {}, [`T${k}`]));
      add((seq) => routerCall(seq, AT, n, 'archive_worker', { name: 'test-lock-plan' }));
      add((seq) => routerReply(seq, AT, n, `第 ${k} 件事安排好了。\n\n做完会告诉你。`));
    });
  block('done', (n) => {
    for (const id of [27, 28, 29])
      by('agy-integration-plan', 1, (seq) => workerTaskOp(seq, AT, 'agy-integration-plan', 'create_task', [`T${id}`]));
    by('agy-integration-plan', 1, (seq) =>
      workerReply(seq, AT, 'agy-integration-plan', '规划已复审并修订，拆成三期，Task 已建好', { inBatch: n }),
    );
    add((seq) =>
      routerCall(seq, AT, n, 'open_worker', {
        name: 'agy-session-exec',
        role: 'execute',
        task: 'T27',
        message: '做 T27：设备上跑通 agy 会话',
      }),
    );
    add((seq) => routerReply(seq, AT, n, 'agy 接入拆成三期，T27 已交给 agy-session-exec，后两期等它完成。'));
  });
  // Stopped before replying: their calls stand between the blocks.
  for (const [name, id] of [
    ['recap-plan', 30],
    ['recap-plan', 31],
    ['sidebar-list-plan', 32],
  ] as const)
    add((seq) => workerTaskOp(seq, AT, name, 'create_task', [`T${id}`]));
  add((seq) => ({ ...systemEvent(seq, AT, { event: 'coordinator_reopened' }), expects: null }));
  block('done', (n) => {
    const session = { n: 1, id: 'as_recap-mechanism-exec', who: 'recap-mechanism-exec' };
    add((seq) => ({
      ...workerMessage(seq, AT, session, 1, 'T24 实测：原来的会话看不到新增工具，换会话后可调。'),
      placement: { ...userSays(seq, AT, '', n).placement },
    }));
    add((seq) => userSays(seq, AT, '锁下移到每个包的测试命令，单测速度保持现在', n));
    add((seq) => routerCall(seq, AT, n, 'create_task', {}, ['T34']));
    add((seq) => routerCall(seq, AT, n, 'open_flag', {}, ['F3']));
    add((seq) =>
      routerCall(seq, AT, n, 'open_worker', {
        name: 'test-lock-exec',
        role: 'execute',
        task: 'T34',
        message: '做 T34。用户选“下移”，单测速度“保持现在”。用独立 worktree。',
      }),
    );
    add((seq) => routerCall(seq, AT, n, 'archive_worker', { name: 'test-lock-plan' }));
    add((seq) => routerCall(seq, AT, n, 'write_status', {}));
    add((seq) =>
      routerReply(
        seq,
        AT,
        n,
        '测试锁按你的选择开工了（T34，test-lock-exec）：锁下移到每个包的测试命令，单测速度保持现在。只跑一两个文件的普通测试不用等。\n\nrecap-mechanism-exec 途中报了一点：**旧会话用不了 `/recap`**，记为 F3，不阻塞。recap 发布后，已有的 Coordinator 要换一个会话才能用。',
      ),
    );
  });
  let asked = 0;
  block('done', (n) => {
    add((seq) =>
      workerReply(seq, AT, 'config-workflow-edit', '已在全局 coordinator.yaml 的 guidelines 里加上工作流', {
        inBatch: n,
      }),
    );
    add((seq) => routerCall(seq, AT, n, 'set_preference', {}));
    add((seq) => routerCall(seq, AT, n, 'archive_worker', { name: 'config-workflow-edit' }));
    asked = add((seq) => routerCall(seq, AT, n, 'ask_user', {}, ['Q83', 'Q84'])).seq;
    add((seq) => routerCall(seq, AT, n, 'write_status', {}));
    add((seq) =>
      routerReply(seq, AT, n, '工作流已写进全局 `coordinator.yaml`。有两处没说清的地方，请回答 Q83 和 Q84。'),
    );
  });
  block('processing', (n) => {
    add((seq) => workerReply(seq, AT, 'sidebar-list-plan', '规划写完了，还没有原型，也没有请用户评审', { inBatch: n }));
    add((seq) =>
      routerCall(seq, AT, n, 'open_worker', {
        name: 'sidebar-list-design',
        role: 'design',
        message: '请基于已写好的规划做 UI 推敲和原型',
      }),
    );
  });
  by('agy-session-verify', 1, (seq) => workerTaskOp(seq, AT, 'agy-session-verify', 'create_task', ['T40']));
  by('agy-session-verify', 1, (seq) =>
    workerReply(seq, AT, 'agy-session-verify', '代码核对完，暂无阻塞问题', { task: 'T27' }),
  );

  const record = freshCoordinator(CALLS_ID, 'p-vibench', 'dev_local', VIBENCH, new Date(AT));
  const demo = {
    ...record.demo,
    work: {
      ...record.demo.work,
      title: 'Coordinator 机制优化',
      router: routerAt('processing', AT, { n: 1, id: 'as_router' }),
      workers: [
        worker('test-lock-exec', working(AT), { role: 'execute' }),
        worker('agy-session-verify', idle(AT), { role: 'verify' }),
      ],
      entries: draft.entries,
      blocks: draft.blocks,
      questions: questionGroup(83, { askedEntry: asked }, [
        ['要不要把 design 角色的描述改得和新流程一致？'],
        ['完全没有界面的后端任务，是否跳过 design？'],
      ]),
    },
  };
  return { ...record, script: 'none', demo: ended ? demoEnd(demo) : demo };
}

export const callsWorld = (options?: Parameters<typeof callsCoordinator>[0]) =>
  coordinatorWorld({ coordinators: [callsCoordinator(options)] });
