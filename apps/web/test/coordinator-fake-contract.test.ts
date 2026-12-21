import { assembleOverview } from '../src/lib/coordinator-sync.ts';
import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import type { World } from '../src/storybook/fake-server.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { questionMaterials } from '../src/storybook/coordinator/project.ts';
import {
  task,
  artifact,
  flag,
  idle,
  itemsOf,
  question,
  routerCall,
  routerReply,
  userRecap,
  userSays,
  userTalks,
  worker,
  workerReply,
  working,
} from '../src/storybook/coordinator/build.ts';
import { freshCoordinator } from '../src/storybook/coordinator/home-demo.ts';
import { coordinatorOf, playCoordinator } from '../src/storybook/fake-server/coordinators.ts';
import { takeQueued, type WorkDemo } from '../src/storybook/coordinator/work-demo.ts';
import { ARTIFACTS_ID, artifactsWorld } from '../src/storybook/scenes/coordinator-artifacts.ts';
import { coordinatorWorld } from '../src/storybook/scenes/coordinators.ts';

// The samples the pretend server and the real one are held to (kb/plans/coordinator/first-ui.md
// 「测试与验证」). The real server's side of them is in apps/server/test/coordinator-api.test.ts,
// coordinator-desktop.test.ts and packages/coordinator/test/first-ui-core.test.ts; a rule changed
// there changes here.

const AT = '2026-12-03T07:00:00.000Z';
const ID = 'crd_t';

function server(change: (demo: WorkDemo) => WorkDemo = (demo) => demo, parts: Partial<World> = {}) {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(ID, 'p-vibench', 'dev_local', where, new Date(AT));
  record.script = 'none';
  record.demo = change(record.demo);
  const fake = new FakeServer(coordinatorWorld({ coordinators: [record], ...parts }));
  // Keep responses asynchronous without simulating network latency in contract tests.
  fake.later = (_ms, run) => queueMicrotask(run);
  return fake;
}

const withWork = (demo: WorkDemo, fields: Partial<WorkDemo['work']>): WorkDemo => ({
  ...demo,
  work: { ...demo.work, ...fields },
});

/** One turn of the Router: the words, a call, the reply. */
const oneTurn = (demo: WorkDemo) =>
  withWork(demo, {
    entries: [
      userSays(1, AT, '做一件事', 1),
      routerCall(2, AT, 1, 'write_status', {}),
      routerReply(3, AT, 1, '做完了'),
    ],
    blocks: [{ n: 1, state: 'done' }],
  });

it('上报操作只接受十分钟内的整毫秒，不改变已读位置', async () => {
  const { api } = server(oneTurn);
  for (const idleMs of [-1, 1.5, 600001])
    await expect(api.markCoordinatorActive(ID, { idleMs })).rejects.toMatchObject({ status: 400 });
  await expect(api.markCoordinatorActive('missing', { idleMs: 0 })).rejects.toMatchObject({ status: 404 });
  for (const idleMs of [0, 600000]) expect(await api.markCoordinatorActive(ID, { idleMs })).toEqual({});
  expect(assembleOverview(await api.getCoordinator(ID)).readSeq).toBeNull();
});

it('个人已读取大，越界拒绝，已结束仍能读，Thread 不变', async () => {
  const { api } = server(oneTurn);
  for (const seq of [0, 1.5, 4])
    await expect(api.markCoordinatorRead(ID, { seq })).rejects.toMatchObject({ status: 400 });
  await expect(api.markCoordinatorRead('missing', { seq: 1 })).rejects.toMatchObject({ status: 404 });
  await api.endCoordinator(ID);
  const before = (await api.getCoordinatorThread(ID)).entries;
  for (const seq of [3, 1]) expect(await api.markCoordinatorRead(ID, { seq })).toEqual({ readSeq: 3 });
  expect(assembleOverview(await api.getCoordinator(ID))).toMatchObject({ readSeq: 3, summary: { readSeq: 3 } });
  expect((await api.getCoordinatorThread(ID)).entries).toEqual(before);
});

it('同批多个回复和明确链接的题，真实 questionReferences 和假 Server 给出同样的消息和文件', async () => {
  const modulePath = new URL('../../../packages/coordinator/src/reads.ts', import.meta.url).pathname;
  const { questionReferences } = await import(modulePath);
  const fake = new FakeServer(artifactsWorld());
  const record = coordinatorOf(fake, ARTIFACTS_ID);
  const questions = [
    question(1, '看 A1', { askedEntry: 4 }),
    question(2, '看 A3', { askedEntry: 5, links: ['other', 'E:2'] }),
    question(3, '照这些做吗？', { askedEntry: 4 }),
  ];
  const submitting = workerReply(1, AT, 'builder', '对比 A2 和 A3。', { inBatch: 1 });
  // Kept from before versions, and as kept now.
  const submitted = ['A1', 'A2-1'].map((id) => ({ id, title: id, path: '/d/' + id }));
  const turns = [
    { ...submitting, content: { ...submitting.content, artifacts: submitted } } as typeof submitting,
    workerReply(2, AT, 'other', '看 A4。', { inBatch: 1 }),
    workerReply(3, AT, 'third', '  ', { inBatch: 1 }),
    routerReply(6, AT, 1, '推荐 A3。'),
  ];
  const asked = [4, 5].map((seq) => routerCall(seq, AT, 1, 'ask_user', {}));
  record.demo = withWork(record.demo, { questions, entries: [...turns.slice(0, 3), ...asked, turns[3]!] });
  const rows = [
    questions,
    asked.map(({ seq }) => ({ seq, batch: 1 })),
    turns.map((entry) => ({ ...entry, ...entry.placement })),
    record.demo.work.artifacts,
  ];
  const db = { select: () => db, from: () => db, where: () => db, orderBy: () => db, all: () => rows.shift() };
  const real = [...questionReferences(db, ARTIFACTS_ID).values()];
  const detail = assembleOverview(await fake.api.getCoordinator(ARTIFACTS_ID));
  const projected = detail.questions.map(({ sources, materials }) => ({ sources, materials }));
  expect(projected).toEqual(real);
  // A1 and A3 are one file: the question that names A3 is asked with that version.
  expect(projected).toEqual([
    { sources: ['E:1', 'E:2', 'E:6'], materials: ['A1-1', 'A2-1'] },
    { sources: ['E:2', 'E:6'], materials: ['A3-1'] },
    { sources: ['E:1', 'E:2', 'E:6'], materials: ['A3-1', 'A2-1'] },
  ]);
});

it('任意几份文件的各版、旧的裸编号和题目里写的编号：真实的 questionMaterials 和假 Server 选出同样的材料', async () => {
  const modulePath = new URL('../../../packages/coordinator/src/components/artifacts.ts', import.meta.url).pathname;
  const real = await import(modulePath);
  const id = fc
    .tuple(fc.integer({ min: 1, max: 4 }), fc.option(fc.integer({ min: 1, max: 3 })))
    .map(([n, version]) => 'A' + n + (version === null ? '' : '-' + version));
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.record({ n: fc.integer({ min: 1, max: 4 }), path: fc.constantFrom('/a', '/b', '/c') }), {
        maxLength: 9,
        selector: ({ n, path }) => n + path,
      }),
      fc.array(id, { maxLength: 4 }),
      fc.array(fc.oneof(id, fc.constantFrom('A2x', 'A1-2-3', '和', '-', ' ')), { maxLength: 6 }),
      fc.integer({ min: 0, max: 10 }),
      (drawn, sources, words, askedEntry) => {
        const count = new Map<number, number>();
        const rows = drawn.map(({ n, path }, at) => {
          const version = (count.get(n) ?? 0) + 1;
          count.set(n, version);
          return artifact(n, path, { path, version, entry: at + 1 });
        });
        const text = words.join(' ');
        // The Server writes the IDs of its records in full before it picks (reads.ts).
        const held = new Set(sources.map((each) => real.displayArtifact(each) as string));
        expect(questionMaterials(rows, sources, text, askedEntry)).toEqual(
          real.questionMaterials(rows)(held, text, askedEntry),
        );
      },
    ),
  );
});

it('内容已清理的 Artifact：记录还在，读它是 410；从来没有的仍是 404', async () => {
  const world = artifactsWorld();
  world.coordinators![0]!.demo.work.artifacts[1]!.clearedAt = AT;
  const { api } = new FakeServer(world);
  const gone = { status: 410, code: 'artifact_cleared' };
  await expect(api.readCoordinatorFileText(ARTIFACTS_ID, 'cfl_a2', 16)).rejects.toMatchObject(gone);
  await expect(api.coordinatorFileInfo(ARTIFACTS_ID, 'cfl_a2')).rejects.toMatchObject(gone);
  await expect(api.coordinatorFileInfo(ARTIFACTS_ID, 'cfl_nobody')).rejects.toMatchObject({ status: 404 });
  expect(assembleOverview(await api.getCoordinator(ARTIFACTS_ID)).artifacts[1]).toMatchObject({ n: 2, clearedAt: AT });
});

it('同一份记录送给真实 coordinatorSummary 和 FakeServer，比较个人游标、回复、截断和取消首题', async () => {
  // Run the Server projection itself. Only its synchronous Drizzle reads are replaced by fixture rows.
  const modulePath = new URL('../../server/src/domain/coordinator-views.ts', import.meta.url).pathname;
  const { coordinatorSummary } = await import(modulePath);
  const questions = [
    question(1, '第一题', { askedEntry: 2, status: 'cancelled' }),
    question(2, '第二题', { askedEntry: 2 }),
  ];
  const flags = Array.from({ length: 24 }, (_, n) => flag(n + 1, '等待', { blocking: true }));
  const fake = server((demo) => withWork(oneTurn(demo), { flags, questions }));
  const record = coordinatorOf(fake, ID);
  const { work } = record.demo;
  const settledReply = { seq: 3, at: AT, preview: '做完了' };
  record.settledReply = settledReply;
  record.readSeq = 1;
  const row = {
    ...record,
    hostTag: record.projectId,
    status: work.life.state,
    endedAt: null,
    title: work.title,
    routerState: work.router.state,
    routerReason: work.router.reason,
    routerStateSince: work.router.since,
  };
  const db = {
    select: () => db,
    from: () => db,
    where: () => db,
    // Both fixture questions share the one group with an open question.
    groupBy: () => db,
    as: () => db,
    innerJoin: () => db,
    orderBy: () => db,
    limit: () => db,
    get: () => ({ ...row, at: AT, seq: 1 }),
    all: () => questions.map((q) => ({ ...q, since: q.createdAt })),
  };
  const real = coordinatorSummary(db, {}, row, 1, [], flags);
  expect((await fake.api.listCoordinators()).coordinators).toEqual([real]);
  expect(assembleOverview(await fake.api.getCoordinator(ID)).summary).toEqual(real);
});

// Same cases as the Server's coordinator-recovery-api tests.
describe('Router and Worker recovery fields', () => {
  const cases = [
    { state: 'stopped', reason: { code: 'turn_timeout', entry: 1 }, needsUser: false },
    { state: 'stopped', reason: { code: 'turn_timeout', entry: 1, final: true }, needsUser: true },
    { state: 'waiting', reason: { code: 'usage_limit', entry: 1, manual: true }, needsUser: true },
    { state: 'waiting', reason: { code: 'usage_limit', entry: 1, manual: false }, needsUser: false },
    { state: 'waiting', reason: { code: 'claude_halted', entry: 1 }, needsUser: false },
  ];

  it.each(cases)(
    'reports attention for $state $reason when needsUser is $needsUser',
    async ({ state, reason, needsUser }) => {
      const api = server((demo) =>
        withWork(demo, {
          workers: [worker('maker', idle(AT))],
          router: {
            ...demo.work.router,
            state,
            reason,
            session: { n: 1, id: 'as_router' } as NonNullable<WorkDemo['work']['router']['session']>,
            since: AT,
          },
        }),
      ).api;
      const detail = assembleOverview(await api.getCoordinator(ID));
      expect(detail.router).toMatchObject({
        needsUser,
        autoRetries: 0,
        switchRequested: false,
        session: { mode: 'isolated' },
      });
      expect(detail.workers).toMatchObject([{ switchRequested: false, sessions: [{ endedReason: null }] }]);
      expect(detail.workerStates).toMatchObject([{ failStreak: 0, failing: false, nextInputSwitch: null }]);
      const attention = needsUser ? [{ kind: 'router', since: AT }] : [];
      expect(detail.summary).toMatchObject({ attention, attentionCount: attention.length });
      expect((await api.listCoordinators()).coordinators[0]).toMatchObject({
        attention,
        attentionCount: attention.length,
      });
    },
  );
});

describe('Coordinator clock observations', () => {
  it('returns empty reminders and a nullable stall by default', async () => {
    const api = server((demo) => withWork(demo, { workers: [worker('maker', idle(AT))] })).api;
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.reminders).toEqual([]);
    expect(detail.workerStates).toMatchObject([{ name: 'maker', stalled: null, lastActivityAt: null }]);
  });

  it('projects the story’s stall on the observation and returns pending reminders in due order', async () => {
    const stall = { line: 'silent', since: AT } as const;
    const earlier = { id: 'R2', dueAt: '2026-12-03T07:04:00.000Z', text: 'Check CI', createdAt: AT };
    const later = { id: 'R1', dueAt: '2026-12-03T07:07:00.000Z', text: 'Check review', createdAt: AT };
    const api = server((demo) => ({
      ...withWork(demo, { workers: [worker('maker', working(AT), { stalled: stall, lastActivityAt: AT })] }),
      reminders: [later, earlier],
    })).api;
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.workerStates).toMatchObject([{ name: 'maker', stalled: stall, lastActivityAt: AT }]);
    expect(detail.workers[0]).not.toHaveProperty('stalled');
    expect(detail.workers[0]).not.toHaveProperty('lastActivityAt');
    expect(detail.reminders).toEqual([earlier, later]);
    expect(detail.summary.attention).toEqual([]);
  });
});

describe('Thread 分页', () => {
  it('空 Thread：两个水位为 null，两侧都不可翻', async () => {
    const api = server().api;
    expect(await api.getCoordinatorThread(ID)).toMatchObject({
      entries: [],
      blocks: [],
      hasBefore: false,
      hasAfter: false,
      lastSeq: null,
      stableSeq: null,
    });
    expect(assembleOverview(await api.getCoordinator(ID))).toMatchObject({
      summary: { started: false, lastActivityAt: null },
      lastSeq: null,
      stableSeq: null,
      readSeq: null,
      router: { currentBlock: null, pending: { count: 0 } },
    });
  });

  it('页首只有动作：块摘要仍给出完整的输入、输出和回复位置，两侧可翻', async () => {
    const page = await server(oneTurn).api.getCoordinatorThread(ID, { after: 1, limit: 1 });
    expect(page.entries.map((entry) => entry.seq)).toEqual([2]);
    expect(page.entries[0]!.placement).toMatchObject({ byBatch: 1, byAttempt: 1, inBatch: null });
    expect(page.blocks[0]).toMatchObject({
      n: 1,
      inputs: { firstSeq: 1, lastSeq: 1 },
      outputs: { firstSeq: 2, lastSeq: 3 },
      replySeq: 3,
    });
    expect(page).toMatchObject({ hasBefore: true, hasAfter: true });
  });

  it('越界给空页，按方向留住还能翻的一侧', async () => {
    const api = server(oneTurn).api;
    expect(await api.getCoordinatorThread(ID, { after: 3 })).toMatchObject({
      entries: [],
      hasBefore: true,
      hasAfter: false,
    });
    expect(await api.getCoordinatorThread(ID, { before: 1 })).toMatchObject({
      entries: [],
      hasBefore: false,
      hasAfter: true,
    });
  });

  it('排着的话进块：seq 不变，归属从排队变成 inBatch，水位随回复追上', async () => {
    const fake = server();
    const sent = await fake.api.sendCoordinatorMessage(ID, '  Keep these edges\n');
    expect(sent.entry).toMatchObject({ seq: 1, content: { text: '  Keep these edges\n' }, session: null });
    expect(sent.entry.placement.inBatch).toBeNull();
    expect(assembleOverview(await fake.api.getCoordinator(ID))).toMatchObject({
      lastSeq: 1,
      stableSeq: 0,
      router: { pending: { count: 1 } },
    });
    playCoordinator(fake, ID, (demo) => ({ ...demo, work: takeQueued(demo.work, 1, AT) }));
    const page = await fake.api.getCoordinatorThread(ID);
    expect(page.entries.map((entry) => [entry.seq, entry.placement.inBatch])).toEqual([[1, 1]]);
    expect(page).toMatchObject({ stableSeq: 0, blocks: [{ n: 1, state: 'processing' }] });
    expect(assembleOverview(await fake.api.getCoordinator(ID)).router).toMatchObject({
      currentBlock: 1,
      pending: { count: 0 },
    });
  });

  it('私聊消息仍在等待 Worker 或附件时，Thread 的稳定水位停在它前面', async () => {
    for (const held of ['worker', 'attachments'] as const) {
      const pending = userTalks(1, AT, 'builder', 'secret');
      pending.placement.held = held;
      const api = server((demo) => withWork(demo, { entries: [pending] })).api;
      expect(await api.getCoordinatorThread(ID)).toMatchObject({ lastSeq: 1, stableSeq: 0 });
    }
  });

  it('超长条目页里截断，单条读到全文', async () => {
    const long = '长'.repeat(40_000);
    const api = server((demo) => withWork(demo, { entries: [userSays(1, AT, long)] })).api;
    const [preview] = (await api.getCoordinatorThread(ID)).entries;
    expect(preview).toMatchObject({ truncated: true });
    const full = await api.getCoordinatorEntry(ID, 1);
    expect(full.entry.content).toEqual({ text: long });
    expect(full.entry).not.toHaveProperty('truncated');
    await expect(api.getCoordinatorEntry(ID, 999)).rejects.toMatchObject({ status: 404, code: 'entry_not_found' });
  });
});

// The server's sample: 'serves the same Question on the board, attention, answer response and Thread'
// (apps/server/test/coordinator-api.test.ts).
describe('Question', () => {
  const asked = (demo: WorkDemo) =>
    withWork(demo, {
      workers: [worker('maker', idle(AT))],
      questions: [
        question(1, 'Which?', {
          impact: 'Deploy waits.',
          options: [{ name: 'a', description: 'First' }, { name: 'b' }],
          recommend: 'a',
          forWorker: 'maker',
          askedEntry: 2,
          createdAt: '2026-12-03T07:05:00.000Z',
        }),
      ],
      entries: [userSays(1, AT, 'go', 1), routerCall(2, AT, 1, 'ask_user', {}, ['Q1'])],
      blocks: [{ n: 1, state: 'done' }],
    });

  it('全貌、汇总的等待项和 Worker 的 state 一起说在等；End 清掉等待项，Question 还在', async () => {
    const api = server(asked).api;
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.questions).toMatchObject([{ n: 1, status: 'open', answer: null }]);
    const attention = [
      {
        kind: 'question',
        n: 1,
        count: 1,
        question: 'Which?',
        impact: 'Deploy waits.',
        forWorker: 'maker',
        askedEntry: 2,
        since: detail.questions[0]!.statusSince,
      },
    ];
    expect(detail.summary).toMatchObject({ attention, attentionCount: 1 });
    expect((await api.listCoordinators()).coordinators[0]!.attention).toEqual(attention);
    expect(detail.workerStates[0]!.state).toEqual({
      state: 'waiting_user',
      waitingFor: 'question',
      reason: null,
      since: '2026-12-03T07:05:00.000Z',
    });
    await api.endCoordinator(ID);
    const ended = assembleOverview(await api.getCoordinator(ID));
    expect(ended.summary).toMatchObject({ attention: [], attentionCount: 0 });
    expect(ended.questions[0]!.status).toBe('open');
    await expect(api.answerCoordinatorQuestionGroup(ID, 2, { answers: [] })).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_ended',
    });
  });

  // The server's samples of a group (apps/server/test/coordinator-api.test.ts; the rules are
  // saveGroupAnswer's, packages/coordinator/src/components/questions.ts).
  const grouped = (demo: WorkDemo) => {
    const each = (n: number, fields: Parameters<typeof question>[2] = {}) =>
      question(n, `Which ${n}?`, {
        impact: `Impact ${n}`,
        options: [{ name: 'a' }, { name: 'b' }],
        recommend: 'a',
        askedEntry: 2,
        createdAt: '2026-12-03T07:05:00.000Z',
        ...fields,
      });
    return withWork(asked(demo), {
      questions: [
        each(1, { status: 'cancelled', cancelledBy: 'router', cancelReason: 'no longer' }),
        each(2),
        each(3),
        each(4, { askedEntry: 3, createdAt: '2026-12-03T07:06:00.000Z' }),
      ],
    });
  };

  it('组备注原样保留，空白省略', async () => {
    for (const note of ['  原话  ', '  ']) {
      const { entry } = await server(grouped).api.answerCoordinatorQuestionGroup(ID, 2, { answers: [], note });
      expect(entry.content).toEqual({
        answers: [
          { n: 2, skipped: true },
          { n: 3, skipped: true },
        ],
        ...(note.trim() && { note }),
      });
    }
  });

  it('摘要一组一条：题数是全组的，题号是最小的还 open 的，话取组首题', async () => {
    const { summary } = assembleOverview(await server(grouped).api.getCoordinator(ID));
    expect(summary.attention).toEqual([
      {
        kind: 'question',
        n: 2,
        askedEntry: 2,
        count: 3,
        question: 'Which 1?',
        impact: 'Impact 1',
        forWorker: null,
        since: '2026-12-03T07:05:00.000Z',
      },
      expect.objectContaining({ n: 4, askedEntry: 3, count: 1 }),
    ]);
    expect(summary.attentionCount).toBe(2);
  });

  it('坏的一项整组都不动：组外的题、重复的题、不认识的选项、空白', async () => {
    const api = server(grouped).api;
    for (const answers of [
      [
        { n: 2, text: 'ok' },
        { n: 4, text: 'other group' },
      ],
      [
        { n: 2, text: 'ok' },
        { n: 2, text: 'again' },
      ],
      [{ n: 2, text: 'ok' }, { n: 1 }, { n: 1 }],
      [
        { n: 2, text: 'ok' },
        { n: 3, option: 'wrong' },
      ],
      [
        { n: 2, text: 'ok' },
        { n: 3, text: ' \r\n ' },
      ],
      [{ n: 2, text: 'ok' }, { n: 3 }],
    ])
      await expect(api.answerCoordinatorQuestionGroup(ID, 2, { answers })).rejects.toMatchObject({
        status: 400,
        code: 'invalid_request',
      });
    await expect(api.answerCoordinatorQuestionGroup(ID, 9, { answers: [] })).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.questions.map((each) => each.status)).toEqual(['cancelled', 'open', 'open', 'open']);
    expect((await api.getCoordinatorThread(ID, {})).entries.filter((each) => each.kind === 'user.answer')).toEqual([]);
  });

  it('提交一次：指向取消题的项忽略，没列出的算跳过，一条 entry，原文逐字；再交 409', async () => {
    const api = server(grouped).api;
    const text = '  保留\r\n 原文  ';
    const response = await api.answerCoordinatorQuestionGroup(ID, 2, {
      answers: [
        { n: 1, option: 'stale' },
        { n: 2, option: 'b', text },
      ],
    });
    expect(response.questions.map((each) => [each.n, each.status, each.answer])).toEqual([
      [1, 'cancelled', null],
      [2, 'answered', { option: 'b', text }],
      [3, 'skipped', null],
    ]);
    expect(response.questions[2]!.answeredBy).not.toBeNull();
    expect(response.entry).toMatchObject({ kind: 'user.answer', to: 'router', links: ['Q2', 'Q3'] });
    expect(response.entry.content).toEqual({
      answers: [
        { n: 2, option: 'b', text },
        { n: 3, skipped: true },
      ],
    });
    const settled = assembleOverview(await api.getCoordinator(ID));
    expect(settled.questions.slice(0, 3)).toEqual(response.questions);
    expect(settled.summary.attention).toEqual([expect.objectContaining({ askedEntry: 3 })]);
    expect(settled.rev).toBeGreaterThan(response.rev);
    await expect(api.answerCoordinatorQuestionGroup(ID, 2, { answers: [] })).rejects.toMatchObject({
      status: 409,
      code: 'question_not_open',
    });
    expect((await api.getCoordinatorThread(ID, {})).entries.filter((each) => each.kind === 'user.answer')).toHaveLength(
      1,
    );
  });

  it('纯空白的文字当没写；空的回答是整组跳过；Router 收走后状态还在', async () => {
    const fake = server(grouped);
    const first = await fake.api.answerCoordinatorQuestionGroup(ID, 2, {
      answers: [{ n: 2, option: 'a', text: ' \n ' }],
    });
    expect(first.questions[1]!.answer).toEqual({ option: 'a' });
    const all = await fake.api.answerCoordinatorQuestionGroup(ID, 3, { answers: [] });
    expect(all.questions.map((each) => each.status)).toEqual(['skipped']);
    expect(all.entry.content).toEqual({ answers: [{ n: 4, skipped: true }] });
    playCoordinator(fake, ID, (demo) => ({ ...demo, work: takeQueued(demo.work, 2, AT) }));
    expect(assembleOverview(await fake.api.getCoordinator(ID)).questions.map((each) => each.status)).toEqual([
      'cancelled',
      'answered',
      'skipped',
      'skipped',
    ]);
  });
});

describe('Worker 会话', () => {
  it('Worker 显示设置与下一次全貌读取一致，归档不能置顶', async () => {
    const api = server((demo) =>
      withWork(demo, {
        workers: [worker('guide', idle(AT), { fullContext: true }), worker('gone', null, { status: 'archived' })],
      }),
    ).api;
    const { worker: saved } = await api.setCoordinatorWorkerDisplay(ID, 'guide', { pinned: true, color: 'green' });
    expect(saved).toMatchObject({
      pinnedAt: expect.any(String),
      color: 'green',
      contextSwitch: { tokens: 400000, cacheTokens: 30000 },
    });
    expect(assembleOverview(await api.getCoordinator(ID)).workers[0]).toEqual(saved);
    await expect(api.setCoordinatorWorkerDisplay(ID, 'gone', { pinned: true })).rejects.toMatchObject({ status: 409 });
    await expect(api.setCoordinatorWorkerDisplay(ID, 'guide', { color: 'red' })).rejects.toMatchObject({ status: 400 });
  });
  const twoWorkers = (demo: WorkDemo): WorkDemo => {
    // Both sessions count their items from 1, as an Issue's session may too.
    const a = itemsOf('as_a');
    const b = itemsOf('as_b');
    return {
      ...withWork(demo, { workers: [worker('a', idle(AT)), worker('b', idle(AT))] }),
      sessions: { as_a: [a.step(AT, 'Bash', 'echo a')], as_b: [b.text(AT, 'b 的话')] },
    };
  };

  it('两条会话同一个数字的 item 各自返回自己的内容；工具详情单条读到', async () => {
    // `details` is the Issue sessions' table: its item 1 is not any Coordinator session's.
    const fake = server(twoWorkers, {
      details: { 1: { input: { command: 'an Issue session' } } },
      sessionDetails: { as_a: { 1: { input: { command: 'echo a' } } } },
    });
    expect(await fake.api.getItem('as_b', 1)).toMatchObject({ kind: 'assistant_text', detail: null });
    expect((await fake.api.listItems('as_a')).items).toMatchObject([{ id: 1, sessionId: 'as_a', kind: 'tool_call' }]);
    expect((await fake.api.listItems('as_b')).items).toMatchObject([
      { id: 1, sessionId: 'as_b', kind: 'assistant_text' },
    ]);
    expect(await fake.api.getItem('as_a', 1)).toMatchObject({ detail: { input: { command: 'echo a' } } });
    await expect(fake.api.getItem('as_a', 2)).rejects.toMatchObject({ status: 404 });
    await expect(fake.api.listItems('as_nobody')).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('Worker 会话的工具详情', () => {
  it('两条会话都有工具步骤且数字相同：各自的详情', async () => {
    const same = (demo: WorkDemo): WorkDemo => ({
      ...withWork(demo, { workers: [worker('a', idle(AT)), worker('b', idle(AT))] }),
      sessions: {
        as_a: [itemsOf('as_a').step(AT, 'Bash', 'echo a')],
        as_b: [itemsOf('as_b').step(AT, 'Bash', 'echo b')],
      },
    });
    const fake = server(same, {
      sessionDetails: {
        as_a: { 1: { input: { command: 'echo a' } } },
        as_b: { 1: { input: { command: 'echo b' } } },
      },
    });
    expect(await fake.api.getItem('as_a', 1)).toMatchObject({ detail: { input: { command: 'echo a' } } });
    expect(await fake.api.getItem('as_b', 1)).toMatchObject({ detail: { input: { command: 'echo b' } } });
  });
});

// apps/server: POST …/messages marks `/recap`, GET …/:id gives the starts (packages/coordinator components/recap.ts).
describe('Recap（API 124）', () => {
  const start = async (api: ReturnType<typeof server>['api']) => assembleOverview(await api.getCoordinator(ID)).recap;

  it('最开头的 /recap 才算，后面是空白或者没有字；写错的、句子中间的、直通给 Worker 的不算', async () => {
    const { api } = server((demo) => withWork(demo, { workers: [worker('a', idle(AT))] }));
    const marked = async (text: string) => {
      const { entry } = await api.sendCoordinatorMessage(ID, text);
      return entry.kind === 'user.message' && entry.content.recap === true;
    };
    for (const text of ['/recap', '/recap 一小时前', '/recap\n只说等我处理的']) expect(await marked(text)).toBe(true);
    for (const text of ['/recapxx', ' /recap', '请 /recap', '@a /recap']) expect(await marked(text)).toBe(false);
  });

  it('默认起点和再往前两条只看手动消息：跳过 /recap、取消了的、会话里直接谈的；之后的条数算全部记录', async () => {
    const cancelled = { held: 'dropped' as const, heldDetail: { kind: 'cancelled' as const, at: AT } };
    const gone = userSays(7, AT, '不要了');
    const { api } = server((demo) =>
      withWork(demo, {
        entries: [
          userSays(1, AT, '一', 1),
          userSays(2, AT, '二', 1),
          userSays(3, AT, '三', 1),
          userSays(4, AT, '四', 1),
          userRecap(5, AT, '/recap', 1),
          userTalks(6, AT, 'a', '私下说', true),
          { ...gone, placement: { ...gone.placement, ...cancelled } },
          routerReply(8, AT, 1, '好'),
        ],
        blocks: [{ n: 1, state: 'done' }],
      }),
    );
    expect(await start(api)).toEqual({
      last: { seq: 4, at: AT, text: '四', after: 4 },
      earlier: [
        { seq: 3, at: AT, text: '三' },
        { seq: 2, at: AT, text: '二' },
      ],
      previous: { seq: 5, at: AT },
    });
  });

  it('什么都没说过：没有起点', async () => {
    expect(await start(server().api)).toEqual({ last: null, earlier: [], previous: null });
  });
});

describe('生命周期和拒绝', () => {
  it('新建 API Router 时预检 API 凭证，Worker 留在订阅上，拒绝时不新建', async () => {
    const { api } = server();
    await expect(api.createCoordinator('p-vibench', 'api')).rejects.toMatchObject({
      status: 409,
      code: 'claude_api_key_missing',
    });
    expect((await api.listCoordinators()).coordinators.map(({ id }) => id)).toEqual([ID]);
    await api.saveClaudeApiCredentials({ apiKey: 'sample-credential-1234' });
    const created = await api.createCoordinator('p-vibench', 'api');
    expect(created.meta.defaults).toStrictEqual({
      router: { agent: 'claude', model: 'claude-sonnet-5-5', effort: null, provider: 'api' },
      default: { agent: 'claude', model: 'claude-sonnet-5-5', effort: null },
    });
  });

  const stoppedBy =
    (code: string, state = 'stopped') =>
    (demo: WorkDemo) =>
      withWork(demo, {
        router: { ...demo.work.router, state, reason: { code, entry: 1 } },
        entries: [userSays(1, AT, 'x', 1)],
        blocks: [{ n: 1, state: 'processing' }],
      });

  it('Router 重试和重开保留全部会话登记，并为新会话分配新 ID', async () => {
    const previous = { n: 1, id: 'as_previous' };
    const current = { n: 2, id: 'as_current' };
    const { api } = server((demo) => {
      const stopped = stoppedBy('turn_error')(demo);
      return withWork(stopped, {
        router: {
          ...stopped.work.router,
          session: current as typeof stopped.work.router.session,
          sessions: [previous, current],
        },
      });
    });
    const retried = await api.retryCoordinatorRouter(ID);
    expect(retried.router.session).toMatchObject({ n: 3 });
    expect(retried.router.session?.id).not.toBe(current.id);
    const registration = (session: { n: number; id: string } | null) => session && { n: session.n, id: session.id };
    expect(retried.router.sessions).toEqual([previous, current, registration(retried.router.session)]);
    expect((await api.listItems(previous.id)).items).toEqual([]);
    expect((await api.endCoordinator(ID)).router.sessions).toEqual(retried.router.sessions);
    const reopened = await api.reopenCoordinator(ID);
    expect(reopened.router.session).toMatchObject({ n: 4 });
    expect(reopened.router.session?.id).not.toBe(retried.router.session?.id);
    expect(reopened.router.sessions).toEqual([...retried.router.sessions, registration(reopened.router.session)]);
    expect(assembleOverview(await api.getCoordinator(ID)).summary.router).not.toHaveProperty('sessions');
  });

  it('结束后的发话、重试、改名、再结束都是 409 coordinator_ended，读照常', async () => {
    const api = server().api;
    await api.endCoordinator(ID);
    for (const write of [
      () => api.sendCoordinatorMessage(ID, 'x'),
      () => api.retryCoordinatorRouter(ID),
      () => api.renameCoordinator(ID, 'x'),
      () => api.endCoordinator(ID),
    ])
      await expect(write()).rejects.toMatchObject({ status: 409, code: 'coordinator_ended' });
    expect(assembleOverview(await api.getCoordinator(ID)).summary.state).toBe('ended');
    expect((await api.reopenCoordinator(ID)).summary).toMatchObject({ state: 'open', endedAt: null });
    await expect(api.reopenCoordinator(ID)).rejects.toMatchObject({ status: 409, code: 'coordinator_not_ended' });
  });

  it('处理中 End 记为 end，Reopen 接着做；原本停下的和等额度的保留原因', async () => {
    const cut = server(stoppedBy('', 'processing')).api;
    expect((await cut.endCoordinator(ID)).router).toMatchObject({ state: 'stopped', reason: { code: 'end' } });
    expect((await cut.reopenCoordinator(ID)).router).toMatchObject({ state: 'processing', reason: null });

    for (const [code, state] of [
      ['uncertain', 'stopped'],
      ['usage_limit', 'waiting'],
    ] as const) {
      const api = server(stoppedBy(code, state)).api;
      expect((await api.endCoordinator(ID)).router).toMatchObject({ state, reason: { code } });
      expect((await api.reopenCoordinator(ID)).router).toMatchObject({ state, reason: { code } });
    }
  });

  it('等设备时重试被拒；空闲时没有可重试的', async () => {
    await expect(server(stoppedBy('device_offline', 'waiting')).api.retryCoordinatorRouter(ID)).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_retry_refused',
    });
    await expect(server().api.retryCoordinatorRouter(ID)).rejects.toMatchObject({ code: 'coordinator_retry_refused' });
  });

  // As the server's takeAttachments (coordinator-files.ts): the uploads become the Coordinator's files on
  // the entry, in the order given; a wrong list is refused whole and takes nothing.
  it('带附件的话：空白的文字也收，附件按给的顺序在 entry 上；对不上的整条 409，上传还在', async () => {
    const fake = server();
    const upload = (name: string) =>
      fake.api.uploadAttachment(new File(['x'], name, { type: 'image/png' }), { name, width: 4, height: 3 });
    const a = await upload('a.png');
    const b = await upload('b.png');
    await expect(fake.api.sendCoordinatorMessage(ID, '看图', [a.id, 'upl_nobody'])).rejects.toMatchObject({
      status: 409,
      code: 'attachments_invalid',
    });
    await expect(fake.api.sendCoordinatorMessage(ID, '看图', [a.id, a.id])).rejects.toMatchObject({
      code: 'attachments_invalid',
    });
    const sent = await fake.api.sendCoordinatorMessage(ID, ' ', [b.id, a.id]);
    expect(sent.entry).toMatchObject({ content: { text: ' ' } });
    expect(sent.entry.attachments?.map((file) => [file.name, file.mime, file.delivered])).toEqual([
      ['b.png', 'image/png', true],
      ['a.png', 'image/png', true],
    ]);
    expect(fake.api.coordinatorFileUrl(ID, sent.entry.attachments![0]!.fileId)).toMatch(/^blob:/);
    // Taken: the same uploads do not go twice.
    await expect(fake.api.sendCoordinatorMessage(ID, '再来', [a.id])).rejects.toMatchObject({
      code: 'attachments_invalid',
    });
  });

  // As the server's overview (apps/server/test/coordinator-files.test.ts): every submission with who
  // submitted it and its stored file, in the order submitted; the Artifacts a Question names are the server's to find.
  it('Artifact：总览里按交的先后给全部字段，Question 带着它的材料；文字按文件读，没有的是 404', async () => {
    const fake = new FakeServer(artifactsWorld());
    const detail = assembleOverview(await fake.api.getCoordinator(ARTIFACTS_ID));
    expect(detail.artifacts.map((each) => each.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(detail.artifacts[1]).toEqual({
      n: 2,
      title: '搜索接口的 plan',
      worker: 'search-split',
      sessionNumber: 1,
      turn: 1,
      version: 1,
      clearedAt: null,
      turnEndEntry: null,
      entry: 2,
      path: '/Users/me/code/vibench/kb/plan.md',
      name: 'plan.md',
      mime: 'text/markdown',
      size: 2048,
      fileId: 'cfl_a2',
      createdAt: expect.any(String),
    });
    const refs = { sources: ['E:11', 'E:13'], materials: ['A7-1', 'A8-1', 'A9-1'] };
    expect(detail.questions).toMatchObject([refs, refs]);
    const receipt = await fake.api.answerCoordinatorQuestionGroup(ARTIFACTS_ID, 12, { answers: [] });
    expect(receipt.questions).toMatchObject([refs, refs]);
    await expect(fake.api.readCoordinatorFileText(ARTIFACTS_ID, 'cfl_a2', 16)).resolves.toEqual({
      text: '# 搜索接口',
      cut: true,
    });
    await expect(fake.api.readCoordinatorFileText(ARTIFACTS_ID, 'cfl_nobody', 16)).rejects.toMatchObject({
      status: 404,
    });
    // An address is no read: a page's is its text, same-origin; an image's a picture.
    expect(fake.api.coordinatorPageUrl(ARTIFACTS_ID, 'cfl_a7')).toMatch(/^blob:/);
    expect(fake.api.coordinatorFileUrl(ARTIFACTS_ID, 'cfl_a5')).toMatch(/^data:text\/x-diff/);
  });

  it('改名裁掉首尾空白，用户的名字优先；纯空白的话和空名字是 400', async () => {
    const fake = server();
    const renamed = await fake.api.renameCoordinator(ID, '  My title  ');
    expect(renamed).toMatchObject({ summary: { title: 'My title' }, meta: { title: 'My title', titleSetBy: 'user' } });
    expect(coordinatorOf(fake, ID).demo.work.title).toBe('My title');
    await expect(fake.api.sendCoordinatorMessage(ID, ' \n')).rejects.toMatchObject({ status: 400 });
    await expect(fake.api.renameCoordinator(ID, '  ')).rejects.toMatchObject({ status: 400 });
  });
});

// Same cases as the Server's coordinator-recovery-api tests (apps/server/test/coordinator-recovery-api.test.ts).
describe('Router 的模式和换会话（10a）', () => {
  const at = { n: 1, id: 'as_router' } as NonNullable<WorkDemo['work']['router']['session']>;

  it('新建时带模式，缺省按文件；PATCH 只能改标题', async () => {
    const { api } = server();
    expect((await api.createCoordinator('p-vibench')).meta.routerMode).toBe('in-project');
    const created = await api.createCoordinator('p-vibench', undefined, { routerMode: 'in-project' });
    expect(created.meta.routerMode).toBe('in-project');
    const id = created.summary.id;
    await expect(api.updateCoordinator(id, {} as never)).rejects.toMatchObject({
      status: 400,
      code: 'invalid_request',
    });
    await expect(api.updateCoordinator(id, { title: ' \n ' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_request',
    });
    expect(assembleOverview(await api.getCoordinator(id)).meta).toMatchObject({
      title: null,
      routerMode: 'in-project',
    });
    const both = await api.updateCoordinator(id, { title: '  New title  ' });
    expect(both.meta).toMatchObject({ title: 'New title', routerMode: 'in-project' });
    expect(both.summary.title).toBe('New title');
  });

  it('换模型和跟随配置文件各留一条记录', async () => {
    const api = server().api;
    const model = { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'high' } as const;
    expect(await api.switchCoordinatorRouterModel(ID, { model })).toMatchObject({ switched: 'none' });
    expect((await api.getCoordinatorThread(ID)).entries.at(-1)).toMatchObject({
      to: null,
      expects: null,
      content: { model },
    });
    await api.switchCoordinatorRouterModel(ID, { followFile: true });
    expect((await api.getCoordinatorThread(ID)).entries.at(-1)).toMatchObject({
      to: null,
      expects: null,
      content: { followsFile: true },
    });
  });

  // Same inputs and observations as apps/server/test/coordinator-session-facts.test.ts.
  it('当前会话的阈值随详情返回，旧值冲突不覆盖，恢复可跨窗口', async () => {
    const session = {
      ...at,
      contextUsage: { usedTokens: 48731, windowTokens: 128000, percent: 38, at: '2026-12-20T00:00:00.000Z' },
      contextSwitch: { tokens: 90500, defaultTokens: 90500, overrideTokens: null, measured: true },
    };
    const { api } = server((demo) =>
      withWork(oneTurn(demo), { router: { ...demo.work.router, state: 'idle', session, sessions: [session] } }),
    );
    const input = { sessionId: at.id, expectedOverrideTokens: null, tokens: 120000, windowTokens: 128000 };
    const save = (patch: Partial<typeof input> = {}) => api.setCoordinatorRouterThreshold(ID, { ...input, ...patch });
    const before = assembleOverview(await api.getCoordinator(ID));
    await expect(save({ sessionId: '' })).rejects.toMatchObject({ status: 400 });
    await expect(save({ windowTokens: -1 })).rejects.toMatchObject({ status: 400 });
    await expect(save({ tokens: 128000 })).rejects.toMatchObject({ status: 400 });
    await expect(save({ windowTokens: 129000 })).rejects.toMatchObject({ code: 'router_threshold_changed' });
    const result = await save();
    expect(result).not.toHaveProperty('switched');
    expect(result.router.session?.contextSwitch).toEqual({
      ...session.contextSwitch,
      tokens: 120000,
      overrideTokens: 120000,
    });
    await expect(save()).rejects.toMatchObject({ code: 'router_threshold_changed' });
    expect(assembleOverview(await api.getCoordinator(ID))).toMatchObject({
      lastSeq: before.lastSeq,
      router: result.router,
    });
    const reset = await api.setCoordinatorRouterThreshold(ID, {
      ...input,
      tokens: null,
      expectedOverrideTokens: 120000,
      windowTokens: null,
    });
    expect(reset.router.session?.contextSwitch).toEqual(session.contextSwitch);
  });

  it('Router 换会话：还没开始是 none，停着是 now，别的记下是 next', async () => {
    const fresh = server().api;
    expect(await fresh.switchCoordinatorRouter(ID)).toMatchObject({
      switched: 'none',
      router: { switchRequested: false },
    });

    const going = server((demo) =>
      withWork(oneTurn(demo), { router: { ...demo.work.router, state: 'idle', session: at, sessions: [at] } }),
    ).api;
    const requests = async (api: typeof going) =>
      (await api.getCoordinatorThread(ID)).entries.filter(
        (entry) => entry.kind === 'system.event' && (entry.content as { event: string }).event === 'switch_requested',
      );
    const before = (await going.getCoordinatorThread(ID)).entries.length;
    const next = await going.switchCoordinatorRouter(ID);
    expect(next).toMatchObject({ switched: 'next', router: { switchRequested: true, session: { id: 'as_router' } } });
    expect(assembleOverview(await going.getCoordinator(ID)).router.switchRequested).toBe(true);
    // The real side: packages/coordinator/test/router-switch.test.ts (one switch_requested, for the user only, first time only).
    const thread = (await going.getCoordinatorThread(ID)).entries;
    expect(thread).toHaveLength(before + 1);
    expect(thread.at(-1)).toMatchObject({
      kind: 'system.event',
      from: 'system',
      to: null,
      expects: null,
      links: [],
      content: { event: 'switch_requested', who: 'router' },
    });
    await going.switchCoordinatorRouter(ID);
    expect(await requests(going)).toHaveLength(1);
    expect(await requests(fresh)).toEqual([]);

    const halted = server((demo) =>
      withWork(demo, {
        router: {
          ...demo.work.router,
          state: 'stopped',
          reason: { code: 'turn_error', entry: 1, final: true },
          session: at,
          sessions: [at],
        },
        entries: [userSays(1, AT, 'x', 1)],
        blocks: [{ n: 1, state: 'processing' }],
      }),
    ).api;
    const now = await halted.switchCoordinatorRouter(ID);
    expect(now).toMatchObject({
      switched: 'now',
      router: { state: 'processing', switchRequested: false, session: { n: 2 } },
    });
    expect(await requests(halted)).toEqual([]);
  });

  describe('换出来的 Router 会话用哪种模式、Thread 里有没有换会话的记录', () => {
    const haltedServer = () =>
      server((demo) =>
        withWork(demo, {
          router: {
            ...demo.work.router,
            state: 'stopped',
            reason: { code: 'turn_error', entry: 1, final: true },
            session: at,
            sessions: [at],
          },
          entries: [userSays(1, AT, 'x', 1)],
          blocks: [{ n: 1, state: 'processing' }],
        }),
      );
    const halted = () => haltedServer().api;
    const switches = async (api: ReturnType<typeof halted>) =>
      (await api.getCoordinatorThread(ID)).entries
        .filter(
          (entry) => entry.kind === 'system.event' && (entry.content as { event: string }).event === 'session_switched',
        )
        .map((entry) => entry.content);

    it('建于配置文件之前，普通重试换新会话沿用原模式', async () => {
      const fake = haltedServer();
      const record = coordinatorOf(fake, ID);
      record.routerMode = 'in-project';
      record.routerSessionModes = { 1: 'isolated' };
      expect((await fake.api.retryCoordinatorRouter(ID)).router.session).toMatchObject({ n: 2, mode: 'isolated' });
    });

    it('重新读取后普通重试换新会话采用新模式，不记手动换会话', async () => {
      const api = halted();
      await api.reloadCoordinatorPreference(ID);
      const retried = await api.retryCoordinatorRouter(ID);
      expect(retried.router.session).toMatchObject({ n: 2, mode: 'in-project' });
      expect(assembleOverview(await api.getCoordinator(ID)).meta.routerMode).toBe('in-project');
      expect(await switches(api)).toEqual([]);
    });

    it('停着时当场换会话：新会话按现在的设置，Thread 记一条 requested 的换会话', async () => {
      const api = halted();
      await api.reloadCoordinatorPreference(ID);
      const now = await api.switchCoordinatorRouter(ID);
      expect(now.router.session).toMatchObject({ n: 2, mode: 'in-project' });
      expect(await switches(api)).toEqual([
        { event: 'session_switched', who: 'router', reason: 'requested', from: 1, to: 2 },
      ]);
    });

    it('当场换会话但新会话开不出来：switched 仍是 now，要求留着，Router 停在 start_failed，不记换会话', async () => {
      const fake = server((demo) =>
        withWork(demo, {
          router: {
            ...demo.work.router,
            state: 'stopped',
            reason: { code: 'turn_error', entry: 1, final: true },
            session: at,
            sessions: [at],
          },
          entries: [userSays(1, AT, 'x', 1)],
          blocks: [{ n: 1, state: 'processing' }],
        }),
      );
      coordinatorOf(fake, ID).routerStartFails = '隔离目录给不出来';
      const now = await fake.api.switchCoordinatorRouter(ID);
      expect(now).toMatchObject({
        switched: 'now',
        router: {
          state: 'stopped',
          switchRequested: true,
          autoRetries: 0,
          reason: { code: 'start_failed', error: '隔离目录给不出来' },
          session: { n: 1 },
        },
      });
      expect(await switches(fake.api)).toEqual([]);
      const stops = (await fake.api.getCoordinatorThread(ID)).entries.filter(
        (entry) => entry.kind === 'system.event' && (entry.content as { event: string }).event === 'router_stopped',
      );
      expect(stops.map((entry) => entry.content)).toEqual([
        { event: 'router_stopped', reason: { code: 'start_failed', error: '隔离目录给不出来' }, batch: 1 },
      ]);
      expect(now.router.reason?.entry).toBe(stops[0]!.seq);
    });

    it('当前会话已收掉（final 时 retire）、登记还在：换会话和普通重试都接着最后的序号，采用新模式', async () => {
      const retired = (demo: WorkDemo) =>
        withWork(demo, {
          router: {
            ...demo.work.router,
            state: 'stopped',
            reason: { code: 'turn_error', entry: 1, final: true },
            session: null,
            sessions: [at],
          },
          entries: [userSays(1, AT, 'x', 1)],
          blocks: [{ n: 1, state: 'processing' }],
        });
      const switching = server(retired).api;
      await switching.reloadCoordinatorPreference(ID);
      expect((await switching.switchCoordinatorRouter(ID)).router.session).toMatchObject({ n: 2, mode: 'in-project' });
      expect(await switches(switching)).toEqual([
        { event: 'session_switched', who: 'router', reason: 'requested', from: 1, to: 2 },
      ]);

      const retrying = server(retired).api;
      await retrying.reloadCoordinatorPreference(ID);
      expect((await retrying.retryCoordinatorRouter(ID)).router.session).toMatchObject({ n: 2, mode: 'in-project' });
      expect(await switches(retrying)).toEqual([]);
    });

    it('先记下要换、还没换成时停下了，再普通重试：这次就是那次换，按现在的设置，记 requested，要求清掉', async () => {
      const api = server((demo) =>
        withWork(demo, {
          router: {
            ...demo.work.router,
            state: 'stopped',
            reason: { code: 'turn_error', entry: 1, final: true },
            switchRequested: true,
            session: at,
            sessions: [at],
          },
          entries: [userSays(1, AT, 'x', 1)],
          blocks: [{ n: 1, state: 'processing' }],
        }),
      ).api;
      await api.reloadCoordinatorPreference(ID);
      const retried = await api.retryCoordinatorRouter(ID);
      expect(retried.router).toMatchObject({ switchRequested: false, session: { n: 2, mode: 'in-project' } });
      expect(await switches(api)).toEqual([
        { event: 'session_switched', who: 'router', reason: 'requested', from: 1, to: 2 },
      ]);
    });
  });

  // The real side: packages/coordinator workers/sessions.ts nextInputSwitch (the Server passes it through as it is);
  // its rules are tested in packages/coordinator/test/worker-switch.test.ts.
  it('Worker 的换会话预测照给的原样转出：已要求、空着而没有预测的只算登记；假 Server 自己换时按核心的规则算', async () => {
    const workers = [
      worker('held', idle(AT), { role: 'advisor', fullContext: true, switchRequested: true, nextInputSwitch: null }),
      worker('free', idle(AT), { role: 'advisor', fullContext: true }),
      worker('busy', working(AT), { role: 'advisor', fullContext: true }),
      worker('gone', idle(AT), { role: 'advisor', fullContext: true, nextInputSwitch: 'dead' }),
      worker('full', idle(AT), { role: 'advisor', fullContext: true, nextInputSwitch: 'tokens' }),
    ];
    const { api } = server((demo) => withWork(demo, { workers }));
    const predicted = async () =>
      Object.fromEntries(
        assembleOverview(await api.getCoordinator(ID)).workerStates.map(({ name, nextInputSwitch }) => [
          name,
          nextInputSwitch,
        ]),
      );
    expect(await predicted()).toEqual({ held: null, free: null, busy: null, gone: 'dead', full: 'tokens' });
    for (const name of ['free', 'busy', 'gone', 'full']) await api.switchCoordinatorWorker(ID, name);
    expect(await predicted()).toEqual({ held: null, free: 'requested', busy: null, gone: 'dead', full: 'requested' });
  });

  it('Worker 换会话：只有 active 的 advisor；不存在 404 说 Worker，别的 409；结束的 coordinator_ended', async () => {
    const workers = [
      worker('helper', idle(AT), { role: 'advisor', fullContext: true }),
      worker('builder', idle(AT), { role: 'execute' }),
      worker('archived', idle(AT), { role: 'advisor', fullContext: true, status: 'archived' }),
      worker('stuck', idle(AT), { role: 'advisor', fullContext: true, failing: true, failStreak: 3 }),
    ];
    const { api } = server((demo) => withWork(demo, { workers }));
    expect(await api.switchCoordinatorWorker(ID, 'helper')).toEqual({ rev: expect.any(Number) });
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.workers.find(({ name }) => name === 'helper')).toMatchObject({ switchRequested: true });
    expect(detail.workerStates.find(({ name }) => name === 'helper')).toMatchObject({ nextInputSwitch: 'requested' });
    // At the failure cap: the request is taken, the next input is refused (worker_failing), so no switch is predicted.
    expect(await api.switchCoordinatorWorker(ID, 'stuck')).toEqual({ rev: expect.any(Number) });
    const stuck = assembleOverview(await api.getCoordinator(ID));
    expect(stuck.workers.find(({ name }) => name === 'stuck')).toMatchObject({ switchRequested: true });
    expect(stuck.workerStates.find(({ name }) => name === 'stuck')).toMatchObject({
      failing: true,
      nextInputSwitch: null,
    });
    await expect(api.switchCoordinatorWorker(ID, 'missing')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      message: 'Worker不存在',
    });
    for (const name of ['builder', 'archived'])
      await expect(api.switchCoordinatorWorker(ID, name)).rejects.toMatchObject({
        status: 409,
        code: 'coordinator_switch_refused',
      });
    await api.endCoordinator(ID);
    for (const write of [
      () => api.switchCoordinatorWorker(ID, 'helper'),
      () => api.switchCoordinatorRouter(ID),
      () => api.reloadCoordinatorPreference(ID),
    ])
      await expect(write()).rejects.toMatchObject({ status: 409, code: 'coordinator_ended' });
  });
});

// The Server's samples: apps/server/test/coordinator-worker-actions.test.ts (API 98).
describe('直通、直接谈、交回和打断（API 98）', () => {
  const talkWorld =
    (fields: Parameters<typeof worker>[2] = {}) =>
    (demo: WorkDemo) =>
      withWork(demo, {
        workers: [worker('builder', working(AT), { interruptible: true, ...fields })],
        questions: [question(1, 'Which?', { forWorker: 'builder', askedEntry: 2, createdAt: AT })],
        entries: [userSays(1, AT, 'go', 1), routerCall(2, AT, 1, 'ask_user', {}, ['Q1'])],
        blocks: [{ n: 1, state: 'done' }],
      });
  const sessionItems = (api: FakeServer['api']) => api.listCoordinatorWorkerItems(ID, 'builder', 1, {});

  it('手动归档后保留问题和颜色、清置顶，只有一次叫醒 Coordinator 的记录', async () => {
    const { api } = server(talkWorld({ pinnedAt: AT, color: 'blue' }));
    const archived = await api.archiveCoordinatorWorker(ID, 'builder');
    expect(archived.entry).toMatchObject({
      kind: 'system.event',
      to: 'router',
      expects: 'act',
      links: ['builder', 'Q1'],
      content: { event: 'worker_archived', worker: 'builder' },
    });
    expect(assembleOverview(await api.getCoordinator(ID)).workers[0]).toMatchObject({
      status: 'archived',
      currentSession: null,
      pinnedAt: null,
      color: 'blue',
    });
    await expect(api.archiveCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_archived',
    });
  });

  it('在会话里说：entry 带 via 和 opens、对谁都不要回应；会话里多一条没有 origin 的输入；替它问的取消、记一条', async () => {
    const { api } = server(talkWorld());
    const text = '  @unknown Use A.\n';
    const { currentSession } = assembleOverview(await api.getCoordinator(ID)).workers[0]!;
    await api.takeOverCoordinatorWorker(ID, 'builder');
    const spoken = await api.sendCoordinatorMessage(ID, text, [], { to: 'builder', via: 'session', takenOver: true });
    expect(spoken).toMatchObject({
      rev: expect.any(Number),
      entry: {
        kind: 'user.message',
        from: 'user',
        to: 'builder',
        expects: null,
        content: { text, via: 'session' },
      },
    });
    // The Worker session the words went into, by its number and id (API 99).
    expect(spoken.entry.inputSession).toEqual(currentSession);
    const input = (await sessionItems(api)).items.findLast((item) => item.kind === 'user_message');
    expect(input).toMatchObject({ text });
    expect(input).not.toHaveProperty('origin');
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.questions).toMatchObject([{ status: 'cancelled', cancelledBy: 'system' }]);
    expect(detail.workerStates).toMatchObject([
      { name: 'builder', takeover: { since: expect.any(String), talked: true }, interruptible: true },
    ]);
    const entries = (await api.getCoordinatorThread(ID)).entries;
    expect(entries).toContainEqual(
      expect.objectContaining({
        kind: 'system.event',
        expects: 'info',
        content: { event: 'questions_cancelled', worker: 'builder', questions: ['Q1'] },
      }),
    );
    // Said again in the same talk: no opens.
    const again = await api.sendCoordinatorMessage(ID, 'more', [], { to: 'builder', via: 'session', takenOver: true });
    expect(again.entry.content).toEqual({ text: 'more', via: 'session' });
  });

  it('直接谈的 Worker 空下来是 waiting_user 的 conversation；接管期间有问题仍等用户', async () => {
    const saidAt = '2026-12-03T07:02:00.000Z';
    const idleTalk = (demo: WorkDemo) =>
      withWork(demo, {
        workers: [worker('builder', idle(AT), { takeover: { since: AT, talked: true } })],
        entries: [userTalks(1, saidAt, 'builder', 'Continue')],
      });
    expect(assembleOverview(await server(idleTalk).api.getCoordinator(ID)).workerStates).toMatchObject([
      {
        takeover: { since: AT, talked: true },
        interruptible: false,
        state: { state: 'waiting_user', waitingFor: 'conversation', reason: null, since: saidAt },
      },
    ]);
    const asked = (demo: WorkDemo) =>
      withWork(idleTalk(demo), {
        questions: [question(1, 'Which?', { forWorker: 'builder', askedEntry: 2, createdAt: AT })],
      });
    expect(assembleOverview(await server(asked).api.getCoordinator(ID)).workerStates).toMatchObject([
      { state: { state: 'waiting_user', waitingFor: 'conversation' } },
    ]);
  });

  it('@名字：发给那个 Worker、给 Router 参考；不带 via，替它问的不取消', async () => {
    const { api } = server(talkWorld());
    const mention = '@builder Continue with A.\n';
    const said = await api.sendCoordinatorMessage(ID, mention);
    expect(said.entry).toMatchObject({ to: 'builder', expects: 'info', content: { text: mention } });
    expect(said.entry.content).not.toHaveProperty('via');
    expect(said.entry.inputSession).toEqual(assembleOverview(await api.getCoordinator(ID)).workers[0]!.currentSession);
    expect((await api.sendCoordinatorMessage(ID, 'to the Router')).entry.inputSession).toBeNull();
    const detail = assembleOverview(await api.getCoordinator(ID));
    expect(detail.questions).toMatchObject([{ status: 'open' }]);
    expect(detail.workerStates).toMatchObject([{ takeover: null }]);
    // Not a Worker's name, or punctuation right after it: the Router's.
    expect((await api.sendCoordinatorMessage(ID, '@nobody hi')).entry.to).toBe('router');
    expect((await api.sendCoordinatorMessage(ID, '@builder：hi')).entry.to).toBe('router');
  });

  it('交回：只在直接谈时；记 handed_back、会话里多一条交回的输入；再交回 409', async () => {
    const { api } = server(talkWorld());
    await expect(api.handBackCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_nothing_to_hand_back',
    });
    await api.takeOverCoordinatorWorker(ID, 'builder');
    await api.sendCoordinatorMessage(ID, 'talk', [], { to: 'builder', via: 'session', takenOver: true });
    const handed = await api.handBackCoordinatorWorker(ID, 'builder');
    expect(handed).toMatchObject({
      rev: expect.any(Number),
      entry: { kind: 'system.event', expects: 'info', content: { event: 'handed_back', worker: 'builder' } },
    });
    const items = (await sessionItems(api)).items;
    expect(items.findLast((item) => item.kind === 'user_message')).toMatchObject({ origin: 'coordinator_handback' });
    expect(assembleOverview(await api.getCoordinator(ID)).workerStates).toMatchObject([{ takeover: null }]);
    await expect(api.handBackCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_nothing_to_hand_back',
    });
  });

  it('打断：在工作时记 interrupt_requested，那个回合以被打断结束；不在工作 409', async () => {
    const { api } = server(talkWorld());
    const interrupted = await api.interruptCoordinatorWorker(ID, 'builder');
    expect(interrupted).toMatchObject({
      entry: { kind: 'system.event', expects: 'info', content: { event: 'interrupt_requested', worker: 'builder' } },
    });
    expect((await sessionItems(api)).items.at(-1)).toMatchObject({ kind: 'turn_end', outcome: 'interrupted' });
    expect(assembleOverview(await api.getCoordinator(ID)).workerStates).toMatchObject([{ interruptible: false }]);
    await expect(api.interruptCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_not_working',
    });
  });

  it('拒绝：缺 to 的 via 和 reactivate 400、没有这个 Worker 404、无效附件 409；什么都没记', async () => {
    const { api } = server(talkWorld());
    const before = (await api.getCoordinatorThread(ID)).entries;
    for (const target of [{ via: 'session' as const }, { reactivate: false }])
      await expect(api.sendCoordinatorMessage(ID, 'Hi', [], target)).rejects.toMatchObject({
        status: 400,
        code: 'invalid_request',
      });
    await expect(api.sendCoordinatorMessage(ID, 'Hi', [], { to: 'missing' })).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
    for (const name of ['missing'])
      for (const action of [api.interruptCoordinatorWorker, api.handBackCoordinatorWorker])
        await expect(action(ID, name)).rejects.toMatchObject({ status: 404, code: 'not_found' });
    // As the server: the uploads are checked first (attachments_invalid), the receiver after; a refusal keeps them.
    const { id: upload } = await api.uploadAttachment(new File(['x'], 'a.png', { type: 'image/png' }), {
      name: 'a.png',
      width: 4,
      height: 3,
    });
    for (const target of [{ to: 'builder' }, {}]) {
      await expect(api.sendCoordinatorMessage(ID, '@builder Hi', ['upl_x'], target)).rejects.toMatchObject({
        status: 409,
        code: 'attachments_invalid',
      });
    }
    expect((await api.getCoordinatorThread(ID)).entries).toEqual(before);
    const mention = '@builder Hi ![[a.png]]\n';
    const { entry } = await api.sendCoordinatorMessage(ID, mention, [upload]);
    const fileId = entry.attachments?.[0]?.fileId;
    expect(entry).toMatchObject({
      to: 'builder',
      content: { text: mention, attachments: [expect.stringMatching(/^cfl_/)] },
      attachments: [{ fileId, name: 'a.png', delivered: true }],
    });
    const image = (await sessionItems(api)).items.findLast((item) => item.kind === 'user_message');
    expect(image).toMatchObject({
      text: `@builder Hi [Image: /Users/me/.vibench/attachments/${ID}/${fileId}/a.png]\n`,
    });
  });

  it('取消还没送出的话：写成 cancelled，再取消一次不变，不算排着；晚了 409，没有这条 404，别的原因没送出 409', async () => {
    const fake = server(talkWorld());
    const { api } = fake;
    const { entry: said } = await api.sendCoordinatorMessage(ID, '不要了');
    const { entry: kept } = await api.sendCoordinatorMessage(ID, '这句要');
    const pending = async () => assembleOverview(await api.getCoordinator(ID)).router.pending.count;
    const before = await pending();
    const gone = await api.cancelCoordinatorMessage(ID, said.seq);
    expect(gone.entry).toMatchObject({
      seq: said.seq,
      content: { text: '不要了' },
      placement: { inBatch: null, held: 'dropped', heldDetail: { kind: 'cancelled', at: expect.any(String) } },
    });
    expect((await api.cancelCoordinatorMessage(ID, said.seq)).entry).toEqual(gone.entry);
    expect(await pending()).toBe(before - 1);

    playCoordinator(fake, ID, (demo) => ({ ...demo, work: takeQueued(demo.work, 1, AT) }));
    const page = await api.getCoordinatorThread(ID);
    expect(page.entries.find(({ seq }) => seq === said.seq)?.placement.inBatch).toBeNull();
    const refuse = (seq: number, status: number, code: string) =>
      expect(api.cancelCoordinatorMessage(ID, seq)).rejects.toMatchObject({ status, code });
    await refuse(kept.seq, 409, 'coordinator_message_already_sent');
    await refuse(9_999, 404, 'entry_not_found');
    // Straight into the Worker's session: too late at once.
    const { entry: direct } = await api.sendCoordinatorMessage(ID, '@builder 看看');
    await refuse(direct.seq, 409, 'coordinator_message_already_sent');
    for (const held of ['attachments', 'worker', 'dropped'] as const) {
      const seq = Math.max(...(await api.getCoordinatorThread(ID)).entries.map((entry) => entry.seq)) + 1;
      const waiting = userTalks(seq, AT, 'builder', 'secret');
      waiting.placement.held = held;
      playCoordinator(fake, ID, (demo) => withWork(demo, { entries: [...demo.work.entries, waiting] }));
      if (held === 'dropped') await refuse(seq, 409, 'coordinator_message_not_sent');
      else expect((await api.cancelCoordinatorMessage(ID, seq)).entry.placement.heldDetail?.kind).toBe('cancelled');
    }
    await api.endCoordinator(ID);
    await refuse(said.seq, 409, 'coordinator_ended');
  });

  it('连着失败到线的 Worker：用户对它说话（会话里或 @名字）或交回，计数清零、不再说到线（sendToWorker 的 human）', async () => {
    const failing = { failStreak: 3, failing: true } as const;
    for (const send of [
      (api: FakeServer['api']) =>
        api.sendCoordinatorMessage(ID, 'again', [], { to: 'builder', via: 'session', takenOver: false }),
      (api: FakeServer['api']) => api.sendCoordinatorMessage(ID, '@builder again'),
    ]) {
      const { api } = server(talkWorld(failing));
      await send(api);
      expect(assembleOverview(await api.getCoordinator(ID)).workerStates).toMatchObject([
        { failStreak: 0, failing: false },
      ]);
    }
    const { api } = server(talkWorld({ ...failing, takeover: { since: AT, talked: true } }));
    await api.handBackCoordinatorWorker(ID, 'builder');
    expect(assembleOverview(await api.getCoordinator(ID)).workerStates).toMatchObject([
      { failStreak: 0, failing: false },
    ]);
  });

  it('归档的 Worker：不带 reactivate 409，@名字也一样；明确带了就回到 active、记 worker_reactivated；打断和交回 409', async () => {
    const { api } = server(talkWorld({ status: 'archived', interruptible: false }));
    expect(assembleOverview(await api.getCoordinator(ID)).workerStates).toMatchObject([
      { takeover: null, interruptible: false },
    ]);
    const before = (await api.getCoordinatorThread(ID)).entries;
    await expect(api.sendCoordinatorMessage(ID, 'Hi', [], { to: 'builder' })).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_archived',
    });
    await expect(api.sendCoordinatorMessage(ID, '@builder Hi')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_archived',
    });
    await expect(api.interruptCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_not_working',
    });
    await expect(api.handBackCoordinatorWorker(ID, 'builder')).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_nothing_to_hand_back',
    });
    expect((await api.getCoordinatorThread(ID)).entries).toEqual(before);
    const file = await api.uploadAttachment(new File(['x'], 'notes.txt'), {
      name: 'notes.txt',
      width: null,
      height: null,
    });
    await expect(api.sendCoordinatorMessage(ID, '@builder Hi', [file.id])).rejects.toMatchObject({
      status: 409,
      code: 'coordinator_worker_archived',
    });
    const back = await api.sendCoordinatorMessage(ID, ' ', [file.id], {
      to: 'builder',
      via: 'session',
      takenOver: false,
      reactivate: true,
    });
    expect(back.entry).toMatchObject({
      to: 'builder',
      content: { text: ' ', via: 'session' },
      attachments: [{ name: 'notes.txt', delivered: true }],
    });
    expect(assembleOverview(await api.getCoordinator(ID)).workers).toMatchObject([{ status: 'active' }]);
    expect((await api.getCoordinatorThread(ID)).entries).toContainEqual(
      expect.objectContaining({ kind: 'system.event', content: { event: 'worker_reactivated', worker: 'builder' } }),
    );
  });

  it('结束之后三处都是 409 coordinator_ended', async () => {
    const { api } = server(talkWorld());
    await api.endCoordinator(ID);
    await expect(
      api.sendCoordinatorMessage(ID, 'Hi', [], { to: 'builder', via: 'session', takenOver: false, reactivate: true }),
    ).rejects.toMatchObject({ status: 409, code: 'coordinator_ended' });
    for (const action of [api.interruptCoordinatorWorker, api.handBackCoordinatorWorker])
      await expect(action(ID, 'builder')).rejects.toMatchObject({ status: 409, code: 'coordinator_ended' });
  });
});

it('只有实际强度变化时，与 Server 同样只更新 workerStates，归档无当前会话时清空', async () => {
  const fake = server((demo) =>
    withWork(demo, {
      workers: [
        worker('helper', idle(AT), { effort: 'high' }),
        worker('past', idle(AT), { status: 'archived', observedEffort: 'low' }),
      ],
    }),
  );
  const before = await fake.api.getCoordinator(ID);
  expect(before.parts.workerStates).toMatchObject([{ observedEffort: null }]);
  expect(before.parts.archivedWorkerStates).toMatchObject([{ observedEffort: null }]);
  expect(before.parts.workers![0]).not.toHaveProperty('observedEffort');
  const full = assembleOverview(before);
  coordinatorOf(fake, ID).demo.work.workers[0]!.observedEffort = 'xhigh';
  const after = await fake.api.getCoordinator(ID, before.digests);
  const modulePath = new URL('../../server/src/domain/coordinator-views.ts', import.meta.url).pathname;
  const { overviewRead } = await import(modulePath);
  full.workerStates[0]!.observedEffort = 'xhigh';
  expect(after).toEqual(overviewRead({ ...full, rev: after.rev }, before.digests));
  expect(after.parts).toEqual({ workerStates: [full.workerStates[0]] });
});

it('概况分开已归档观测，只回有变化的份，正文和全部备注另读', async () => {
  const content = '正文'.repeat(300);
  const { api } = server((demo) =>
    withWork(demo, {
      workers: [
        worker('done', idle(AT), { status: 'archived', lastMessage: { text: '一行\n下一行', seq: 1, at: AT } }),
      ],
      tasks: [task(1, '工作', { content, note: '进展' })],
    }),
  );
  const read = await api.getCoordinator(ID);
  const modulePath = new URL('../../server/src/domain/coordinator-views.ts', import.meta.url).pathname;
  const { overviewRead } = await import(modulePath);
  const full = assembleOverview(read);
  expect(read).toEqual(overviewRead(full));
  expect(read.parts.workerStates).toEqual([]);
  expect(read.parts.archivedWorkerStates).toMatchObject([{ lastMessage: { text: '一行' } }]);
  expect(read.parts.tasks![0]).toMatchObject({ summary: content.slice(0, 200), latestNote: { text: '进展' } });
  expect(read.parts.tasks![0]).not.toHaveProperty('content');
  expect(read.parts.tasks![0]).not.toHaveProperty('notes');
  const again = await api.getCoordinator(ID, read.digests);
  expect(again.parts).toEqual({});
  expect(again).toEqual(overviewRead({ ...full, rev: again.rev }, read.digests));
  expect(await api.getCoordinatorTask(ID, 1)).toMatchObject({ content, notes: [{ text: '进展' }] });
  await expect(api.getCoordinatorTask(ID, 2)).rejects.toMatchObject({ status: 404 });
  await expect(api.getCoordinatorTask(ID, 0)).rejects.toMatchObject({ status: 400 });
});
