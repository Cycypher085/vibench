import { idle, itemsOf, routerCall, routerReply, userSays, worker, working } from '../coordinator/build.ts';
import { appStart, type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
import { demoEnd, routerAt, VIBENCH } from '../coordinator/work-demo.ts';
import type { World } from '../fake-server.ts';
import { device, project, world } from '../fixtures.ts';

// What the Coordinator pages' stories put on the pretend server: three Coordinators of the vibench
// project (one going, one whose Router stopped with a blocking Flag, one ended), and the projects a
// new one can be made in, one of them on a device that is offline.

export function coordinatorWorld(parts: Partial<World> = {}): World {
  const atlas = device({ id: 'dev_local', name: 'Atlas' });
  const orbit = device({ id: 'dev_orbit', name: 'Orbit', online: false });
  const registered = (id: string, name: string, deviceId: string) =>
    project({ id, name, deviceId, path: `~/code/${name}` });
  return world({
    devices: [atlas, orbit],
    projects: [
      registered('p-vibench', 'vibench', atlas.id),
      registered('p-notes', 'notes-site', atlas.id),
      registered('p-mobile', 'mobile-app', orbit.id),
    ],
    coordinators: appStart().coordinators,
    ...parts,
  });
}

/** c-search as a system upgrade left it: ended by the Server, which says why on the Thread. */
export function upgradedWorld(): World {
  const going = appStart().coordinators.find((each) => each.id === 'c-search')!;
  return coordinatorWorld({
    coordinators: [{ ...going, script: 'none', demo: demoEnd(going.demo, 'system_upgrade') }],
  });
}

export const LONG_ID = 'crd_long';

const AT = '2026-12-03T07:00:00.000Z';

export const BASH_ID = 'crd_bash';

/** The first turn of an in-project Router. Only at turn end does the Server credit the built-ins. */
export function bashCoordinator(done = false): DemoCoordinator {
  const record = freshCoordinator(BASH_ID, 'p-vibench', 'dev_local', VIBENCH, new Date(AT));
  const session = { n: 1, id: 'as_router', who: 'router' };
  const dir = 'kb/plans/2026-12-15-refresh-and-state/';
  const bash = (seq: number, command: string) => ({
    ...routerCall(seq, AT, done ? 1 : null, 'Bash', {}),
    kind: 'router.call' as const,
    content: { tool: 'Bash', builtin: true as const, args: { command }, at: AT, item: seq },
  });
  const name = 'state-boundary';
  const calls = [
    routerCall(2, AT, 1, 'read_status', {}, [], { read: true }),
    routerCall(3, AT, 1, 'list_issues', {}, [], { read: true }),
    routerCall(4, AT, 1, 'write_status', {}),
    routerCall(5, AT, 1, 'create_task', {}, ['T1']),
    routerCall(6, AT, 1, 'create_task', {}, ['T2']),
    routerCall(7, AT, 1, 'open_worker', { name, role: 'execute', task: 'T1', message: '继续推进至完成。现在做 T1。' }),
    routerCall(8, AT, 1, 'open_flag', {}, ['F1']),
    bash(9, `ls ${dir} && git status --short | head -30 && git log -3`),
    bash(10, `cat ${dir}state-boundary.md; echo ===; git diff --stat`),
  ];
  const work = record.demo.work;
  return {
    ...record,
    script: 'none',
    routerMode: 'in-project',
    demo: {
      ...record.demo,
      work: {
        ...work,
        title: '减少刷新与状态边界：收尾二期',
        router: routerAt(done ? 'idle' : 'processing', AT, session),
        workers: [worker(name, working(AT), { role: 'execute' })],
        entries: [
          userSays(1, AT, `${dir} 继续推进至完成`, 1),
          ...calls.map((call) => ({ ...call, session, turn: 1 })),
          ...(done ? [routerReply(11, AT, 1, '已核对工作区，正在推进 T1。')] : []),
        ],
        blocks: [{ n: 1, state: done ? 'done' : 'processing' }],
      },
    },
  };
}

/**
 * One Coordinator with a long Thread, 60 turns of a question and a reply (seq 1–120), and a Worker
 * whose session is longer than a page of items.
 */
export function longCoordinator(): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(LONG_ID, 'p-vibench', 'dev_local', where, new Date(AT));
  const turns = Array.from({ length: 60 }, (_, at) => at + 1);
  const session = itemsOf('as_long');
  const items = Array.from({ length: 30 }, (_, at) => [
    session.input(AT, `第 ${at + 1} 个任务`),
    session.step(AT, 'Bash', `echo ${at + 1}`),
    session.text(AT, `第 ${at + 1} 个任务做完了。`),
    session.end(AT),
  ]).flat();
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      sessions: { as_long: items },
      work: {
        ...record.demo.work,
        title: '很长的一条',
        workers: [worker('long', idle(AT))],
        entries: turns.flatMap((n) => [
          userSays(2 * n - 1, AT, `第 ${n} 个问题`, n),
          routerReply(2 * n, AT, n, `第 ${n} 个回答`),
        ]),
        blocks: turns.map((n) => ({ n, state: 'done' })),
      },
    },
  };
}

export const longWorld = () => coordinatorWorld({ coordinators: [longCoordinator()] });

export const QUEUED_ID = 'crd_queued';

/**
 * The Router stopped on its first block (seq 1) and the user went on talking: 119 messages wait. The
 * page reads the latest page and then the current block's, which leaves 51–70 unread between them.
 */
function queuedCoordinator(): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(QUEUED_ID, 'p-vibench', 'dev_local', where, new Date(AT));
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      work: {
        ...record.demo.work,
        title: '排了很多话',
        router: {
          ...record.demo.work.router,
          state: 'stopped',
          reason: { code: 'turn_error', entry: 1, error: 'overloaded_error', final: true },
        },
        entries: [
          userSays(1, AT, '开始', 1),
          ...Array.from({ length: 119 }, (_, at) => userSays(at + 2, AT, `排着的第 ${at + 2} 条`)),
        ],
        blocks: [{ n: 1, state: 'processing' }],
      },
    },
  };
}

export const queuedWorld = () => coordinatorWorld({ coordinators: [queuedCoordinator()] });
