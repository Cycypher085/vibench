import { composeReply } from '@vibench/prompts';
import type { World } from '../fake-server.ts';
import { ago, DEVICE_ID, ISSUE_ID, observation, PROJECT_ID, REPO, session, Timeline, worktree } from '../fixtures.ts';
import { EMPTY_REPORT, seedReport } from '../report-fixture.ts';
import { addVersion, holdFile, refOf } from '../fake-server/files.ts';
import { ended } from './process.ts';
import { withChanges } from '../issue-changes.ts';
import { scene } from './timeline.ts';

/** The work and its separate verification: the latest report survives another Reporter attempt. */
export function reportedSessions(status: 'reported' | 'reporting' | 'failed' = 'reported') {
  const held = ended();
  const issue = held.issues[0]!;
  const work = issue.run.session!;
  work.title = '实现回报展示';
  work.report = {
    ...EMPTY_REPORT,
    id: 'rep_work',
    status: 'reported',
    error: null,
    at: ago(120),
    development: 'done',
    verification: 'none',
    outcome: { followUp: 'verification' },
    followUpAt: ago(110),
    conclusion: '会话列表和会话栏已经显示回报。开发测试通过，接下来由验证会话检查页面。',
  };
  // The verification session's own last words, which 待你处理 shows under the Reporter's box.
  const words = new Timeline({ sessionId: 'ses_verification', firstId: 900, startedAgo: 25 * 60 })
    .user('验证这次的回报展示。', { origin: 'verification' })
    .started()
    .text(
      '验证做完了：桌面和手机的会话栏、会话列表都显示了回报，每个回合都有自己的回报，点开可读结论全文。\n\n沿用了做事会话的 `checks.log`，9 个测试通过。iPhone 的键盘行为和实机字体我在这里看不到，需要你在真机上确认。',
    )
    .turnEnd('completed');
  const verification = session({
    id: 'ses_verification',
    name: 'verification',
    title: '核对手机和桌面的回报',
    source: 'verification',
    previousSessionId: work.id,
    writesCode: false,
    status: 'ended',
    endedAt: ago(10),
    lastSeq: words.lastSeq,
    report: {
      ...EMPTY_REPORT,
      status,
      error: status === 'failed' ? 'Reporter 连接中断，请重试' : null,
      at: ago(15),
      verification: 'done',
      verdict: 'needs_user',
      confirmItems: ['iPhone 键盘行为', '手机实机字体'],
      outcome: { verdict: 'needs_user' },
      conclusion:
        '桌面和手机的回报均已核对，沿用了做事会话的测试日志 /Users/me/Code/shop-api/tmp/verification-1/reporter-behavior-checks.log。\n回合上的标签和结论折起最多三行，展开后可以读完。\n需要在 iPhone 实机确认键盘行为和字体。',
      id: 'rep_checks',
      submissions: [{ id: 'sub_checks', kind: 'verification', number: 1 }],
    },
    verification: { number: 1, verdict: 'needs_user', submittedAt: ago(15) },
  });
  issue.run.sessions = [work];
  issue.run.session = verification;
  issue.run.status = 'pending_acceptance';
  // The verification's report raised the wait: 待你处理 shows what it handed in.
  issue.run.attention = { reason: 'verification_needs_user', since: ago(15), note: null, reportId: 'rep_checks' };
  const file = holdFile(held, { file: () => 'fil_checks', item: () => 'unused', version: () => 'unused' }, { name: 'checks.log', mime: 'text/plain', text: 'Reporter behavior checks\n9 tests passed\nSession view mapping: passed\n' }, { issueId: ISSUE_ID, deviceId: DEVICE_ID, path: '/tmp/checks.log', at: ago(15) });
  held.submissions = [{ kind: 'verification', id: 'sub_checks', number: 1, sessionId: verification.id, verdict: 'needs_user', conclusion: verification.report!.conclusion, confirmItems: ['iPhone 键盘行为', '手机实机字体'], submittedAt: ago(15), report: null, verificationPlan: null, invalidatedAt: null, files: [refOf(held, file)] }];
  held.items[verification.id] = words.items;
  seedReport(held, work);
  seedReport(held, verification);
  return held;
}

/**
 * A worktree issue whose merge waits on the user (as Issue #33 did): the work session checked its own
 * work, 待你确认 (第 1 次), and the user moved the issue to To Merge, which settled that one; the merge
 * session resolved its conflicts, merged, and its verification (第 2 次) waits on the user. Only the
 * second asks: the first is a record now, and its row says the process instead.
 */
export function mergeNeedsUser(): World {
  const held = ended();
  const issue = held.issues[0]!;
  const work = issue.run.session!;
  work.title = '会话列表只标正在等的待你确认';
  work.report = {
    ...EMPTY_REPORT, status: 'reported', error: null, at: ago(300), development: 'done', verification: 'done', verdict: 'needs_user', confirmItems: ['手机上会话列表的颜色'], outcome: { verdict: 'needs_user' },
    conclusion: '会话列表、卡片和验证记录都按 Issue 正在等的验证着色。单元测试通过；手机上的颜色要你看一眼。',
    id: 'rep_self', submissions: [{ id: 'sub_self', kind: 'verification', number: 1 }],
  };
  work.verification = { number: 1, verdict: 'needs_user', submittedAt: ago(300) };
  const words = new Timeline({ sessionId: 'ses_merge', firstId: 900, startedAgo: 15 * 60 })
    // The user changed the merge prompt for this merge (Issue #100): the timeline row says 你改过.
    .user('把这个 Issue 的工作合并到 main。这次只跑单元测试。', { origin: 'merge', edited: true })
    .started()
    .text('rebase 时 `SessionList.tsx` 有冲突，按两边的改动合在一起，已合进 main。合并后的会话列表要你再看一眼。')
    .turnEnd('completed');
  const merge = session({ id: 'ses_merge', name: 'merge', title: '合并到 main', source: 'merge', previousSessionId: work.id, status: 'running', busy: false, lastSeq: words.lastSeq, report: {
    ...EMPTY_REPORT, status: 'reported', error: null, at: ago(10), verification: 'done', verdict: 'needs_user', confirmItems: ['合并后的会话列表'], outcome: { merge: 'done', attention: 'merge_needs_user' },
    conclusion: 'rebase 时 SessionList.tsx 有冲突，按两边的改动合在一起，已合进 main。合并后的会话列表要你再看一眼。',
    id: 'rep_merge', submissions: [{ id: 'sub_merge', kind: 'verification', number: 2 }],
  }, verification: { number: 2, verdict: 'needs_user', submittedAt: ago(10) } });
  issue.run.sessions = [work];
  issue.run.session = merge;
  issue.run.status = 'pending_merge';
  issue.board.categoryId = `cat_${PROJECT_ID}_to_merge`;
  issue.run.toMergeAt = ago(290);
  issue.run.workspace = 'worktree';
  issue.run.worktree = worktree({ observation: observation({ ahead: 0, integrated: true }) });
  // The merge session's report raised the wait: its verification is what the issue waits for.
  issue.run.attention = { reason: 'merge_needs_user', since: ago(10), note: null, reportId: 'rep_merge' };
  const verification = (id: string, number: number, sessionId: string, report: NonNullable<typeof work.report>) => ({
    kind: 'verification' as const, id, number, sessionId, verdict: 'needs_user', conclusion: report.conclusion, confirmItems: report.confirmItems, submittedAt: report.at, report: null, verificationPlan: null, invalidatedAt: null, files: [],
  });
  held.submissions = [verification('sub_self', 1, work.id, work.report), verification('sub_merge', 2, merge.id, merge.report!)];
  held.items[merge.id] = words.items;
  seedReport(held, work);
  seedReport(held, merge);
  return held;
}

/**
 * The server stopped background tasks of a work session (kb/plans/2026-11-12-background-task-timeout.md):
 * turn 1 left its walkthrough to a background sub agent, whose report command outlived it; once the
 * turn ended, the server stopped that orphan, which woke claude for turn 2. Turn 2 left
 * `pnpm test:hosted` in the background; 20 minutes on, the server told claude so and stopped it, and
 * turn 3 ended with the report: it checked its own work, and one item waits for the user's
 * confirmation as after any turn (kb/plans/2026-11-19-background-stop-not-attention.md). The stop
 * stands on the session (backgroundStop) until the user's next input: 待你处理 warns about it.
 */
export function backgroundStopped(): World {
  const t = new Timeline({ startedAgo: 60 * 60 })
    .user('给结账页加上优惠券校验，做完跑一遍走查。')
    .started()
    .text('先看现有的结账流程。')
    .tool('Read', 'src/checkout/coupon.ts')
    .tool('Edit', 'src/checkout/coupon.ts')
    .tool('Bash', 'pnpm test test/coupon.test.ts')
    .tool('Agent', '走查结账页的优惠券校验')
    .text('走查交给后台的子 agent 去跑了，跑完我再接着看。')
    .turnEnd('completed', { durationMs: 212_000, numTurns: 9, backgroundPending: true })
    .pause(6 * 60)
    .backgroundStopped('orphan', ['cat > tmp/walkthrough/report.md <<EOF'])
    .text('走查子 agent 写报告的那条命令被停掉了，报告它已经写完：过期券、满减门槛、叠加三种情况都按预期提示。')
    .tool('Bash', 'pnpm test:hosted', 'done')
    .text('最后在后台跑一遍 `pnpm test:hosted`，跑完再总结。')
    .turnEnd('completed', { durationMs: 41_000, numTurns: 3, backgroundPending: true })
    .pause(20 * 60)
    .user(composeReply({ kind: 'background_timeout', minutes: 20, tasks: ['pnpm test:hosted'] }), { origin: 'background_timeout' })
    .backgroundStopped('timeout', ['pnpm test:hosted'], 20)
    .text('`pnpm test:hosted` 跑了 20 分钟还没结束，已被停掉，没有拿到结果。\n\n优惠券校验做完了：单元测试通过，走查的报告在 `tmp/walkthrough/report.md`。托管 Web 的检查需要另外再跑一次。')
    .turnEnd('completed', { durationMs: 18_000, numTurns: 2 });
  const at = ago(30);
  const confirmItems = ['托管 Web 的检查（pnpm test:hosted 被停掉，没有结果）'];
  const work = session({
    title: '结账页的优惠券校验',
    status: 'running',
    busy: false,
    lastSeq: t.lastSeq,
    backgroundStop: { at: ago(31), minutes: 20, tasks: [{ taskId: 'bhosted01', description: 'pnpm test:hosted' }] },
    report: {
      ...EMPTY_REPORT,
      status: 'reported',
      error: null,
      at,
      development: 'done',
      verification: 'done',
      verdict: 'needs_user',
      confirmItems,
      outcome: { verdict: 'needs_user' },
      conclusion: '优惠券校验做完了，单元测试和走查通过。pnpm test:hosted 在后台跑了 20 分钟被 Server 停掉，没有结果。',
      id: 'rep_background',
      submissions: [{ id: 'sub_background', kind: 'verification', number: 1 }],
    },
    verification: { number: 1, verdict: 'needs_user', submittedAt: at },
  });
  const held = scene(
    {
      title: '结账页的优惠券校验',
      run: {
        status: 'pending_acceptance',
        session: work,
        attention: { reason: 'verification_needs_user', since: at, note: null, reportId: 'rep_background' },
      },
    },
    t,
  );
  seedReport(held, work);
  const origin = { issueId: ISSUE_ID, deviceId: DEVICE_ID, path: `${REPO}/tmp/walkthrough`, at };
  const ids = (name: string) => ({ file: () => `fil_background_${name}`, item: () => 'unused', version: () => 'unused' });
  const report = holdFile(held, ids('report'), {
    name: 'verification-report.md', mime: 'text/markdown',
    text: '# 优惠券校验的验证\n\n过期券、满减门槛、叠加三种情况都按预期提示，单元测试 12 个通过，走查报告在 tmp/walkthrough/report.md。\n\n## 没验证的\n\n- 托管 Web 的检查：pnpm test:hosted 跑了 20 分钟被停掉。\n',
  }, origin);
  const log = holdFile(held, ids('log'), { name: 'walkthrough.log', mime: 'text/plain', text: 'expired coupon: ok\nthreshold: ok\nstacking: ok\n' }, origin);
  held.submissions = [{
    kind: 'verification', id: 'sub_background', number: 1, sessionId: work.id, verdict: 'needs_user', conclusion: work.report!.conclusion, confirmItems,
    submittedAt: at, report: refOf(held, report), verificationPlan: null, invalidatedAt: null, files: [refOf(held, log)],
  }];
  return held;
}

/** A design page as the design skill writes it: a fragment, the viewer adds the rest. */
const designPage = (title: string, body: string) =>
  `<main style="padding:24px;font-family:system-ui"><h1>${title}</h1><p>${body}</p></main>`;

const DESIGNS = [
  { name: 'a-cards.html', title: '一行最近用过的卡片', body: '最近用过的三个模型排成一行，下面是全部清单。' },
  { name: 'b-groups.html', title: '按厂商分组的清单', body: '每个厂商一组，组内按新旧排。' },
  { name: 'c-search.html', title: '搜索优先', body: '打开就是搜索框，常用的列在下面。' },
];

/**
 * A work session that says its work is done, no verification to follow (验证关着): 开发完成，等你看.
 * Nobody accepted it, so the issue stays In Progress, and ending it is 完成, not 确认通过.
 */
export function developmentDone(): World {
  const t = new Timeline({ startedAgo: 20 * 60 })
    .user('会话列表的每一行显示回报的结论。')
    .started()
    .text('做好了：会话列表每一行显示回报的结论，最多两行，`pnpm test` 通过。')
    .turnEnd('completed', { durationMs: 80_000, numTurns: 9 });
  const at = ago(60);
  const work = session({
    title: '会话列表显示回报',
    status: 'running',
    busy: false,
    lastSeq: t.lastSeq,
    report: {
      ...EMPTY_REPORT,
      status: 'reported',
      error: null,
      at,
      development: 'done',
      verification: 'none',
      outcome: { attention: 'development_done' },
      conclusion: '会话列表每一行显示回报的结论，最多两行。开发测试通过；验证关着，这一轮不自动验证。',
      id: 'rep_done',
    },
  });
  const held = scene(
    {
      title: '会话列表显示回报',
      run: {
        status: 'running',
        session: work,
        attention: { reason: 'development_done', since: at, note: null, reportId: 'rep_done' },
      },
    },
    t,
  );
  seedReport(held, work);
  return held;
}

/**
 * A design session whose turn ended, its report handing in three design pages (an artifacts
 * submission): 待你处理 shows the Reporter's conclusion, claude's words with the paths of the pages
 * opening them, and the pages. `askedAgain`: the user then asked one more thing and claude answered
 * without calling a tool, a turn with no report of its own: the wait is not the report's, and
 * 待你处理 shows none of it.
 */
export function designReported(askedAgain = false): World {
  const t = new Timeline({ startedAgo: 30 * 60 })
    .user('重新设计模型选择：出三版可以点着试的设计稿。')
    .started()
    .text(
      '三版设计稿都写好了，放在 `tmp/design/` 下：\n\n1. `tmp/design/a-cards.html`：一行最近用过的卡片，下面是全部清单\n2. `tmp/design/b-groups.html`：按厂商分组的清单\n3. `tmp/design/c-search.html`：搜索优先\n\n我倾向第一版。没有改 `src/models.ts`。',
    )
    .turnEnd('completed', { durationMs: 95_000, numTurns: 7 });
  if (askedAgain)
    t.user('第一版的卡片多了能横着滑吗？')
      .started()
      .text('能。卡片一行放不下时横着滑，不换行；清单不受影响。要的话我在第一版里加上。')
      .turnEnd('completed', { durationMs: 6_000, numTurns: 1 });
  const at = ago(askedAgain ? 20 * 60 : 60);
  const design = session({
    name: 'design',
    title: '重新设计模型选择',
    purpose: 'design',
    status: 'running',
    busy: false,
    lastSeq: t.lastSeq,
    report: {
      ...EMPTY_REPORT,
      status: 'reported',
      error: null,
      at,
      development: 'none',
      verification: 'none',
      conclusion: '写了三版模型选择的设计稿，都能在页面里点着试。倾向第一版：一行最近用过的卡片，下面是全部清单。',
      id: 'rep_design',
      submissions: [{ id: 'sub_design', kind: 'artifacts', number: 1 }],
    },
  });
  const held = scene(
    {
      title: '重新设计模型选择',
      run: {
        status: 'running',
        session: design,
        // The second turn called no tool: no report raised the wait.
        attention: { reason: 'turn_end', since: askedAgain ? ago(30) : at, note: null, reportId: askedAgain ? null : 'rep_design' },
      },
    },
    t,
  );
  seedReport(held, design, t.items.find((item) => item.kind === 'turn_end')!.id);
  const ids = {
    file: (name: string) => `fil_${name}`,
    item: (name: string) => `ii_${name}`,
    version: (name: string, version: number) => `iiv_${name}_${version}`,
  };
  const files = DESIGNS.map(({ name, title, body }) => {
    const file = holdFile(held, ids, { name, mime: 'text/html', text: designPage(title, body) }, { issueId: ISSUE_ID, deviceId: DEVICE_ID, path: `${REPO}/tmp/design/${name}`, at });
    addVersion(held, ids, file, design.id, at);
    return refOf(held, file);
  });
  held.submissions = [{ kind: 'artifacts', id: 'sub_design', number: 1, title: '模型选择的三版设计稿', sessionId: design.id, submittedAt: at, files }];
  held.activities = [
    { id: 'act_design', issueId: ISSUE_ID, kind: 'artifacts_submitted', data: { submissionId: 'sub_design', title: '模型选择的三版设计稿', count: files.length }, sessionId: design.id, sessionItemId: null, attention: null, createdAt: at, updatedAt: at },
  ];
  return held;
}

/**
 * designReported, and three more batches the design session handed in after it
 * (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md): 卡片改大 (a-cards.html V2), 加一页暗色
 * (d-dark.html, in no other batch) and 搜索改版 (c-search.html V2). Four batches: the block shows the
 * newest three and 全部产物（共 4 批）; 待你处理 still shows the report's first batch.
 */
export function designBatches(): World {
  const held = designReported();
  const design = held.issues[0]!.run.session!;
  const later = [
    { id: 'sub_cards', title: '卡片改大', name: 'a-cards.html', body: '卡片改成两行高，一行放两个。' },
    { id: 'sub_dark', title: '加一页暗色', name: 'd-dark.html', body: '第一版的暗色模式。' },
    { id: 'sub_search', title: '搜索改版', name: 'c-search.html', body: '搜索框放大，结果按厂商分组。' },
  ];
  later.forEach(({ id, title, name, body }, index) => {
    const at = ago(50 - index * 10);
    const ids = {
      file: () => `fil_${id}`,
      item: (named: string) => `ii_${named}`,
      version: (named: string, version: number) => `iiv_${named}_${version}`,
    };
    const file = holdFile(held, ids, { name, mime: 'text/html', text: designPage(title, body) }, { issueId: ISSUE_ID, deviceId: DEVICE_ID, path: `${REPO}/tmp/design/${name}`, at });
    addVersion(held, ids, file, design.id, at);
    held.submissions!.push({ kind: 'artifacts', id, number: index + 2, title, sessionId: design.id, submittedAt: at, files: [refOf(held, file)] });
    held.activities!.push({ id: `act_${id}`, issueId: ISSUE_ID, kind: 'artifacts_submitted', data: { submissionId: id, title, count: 1 }, sessionId: design.id, sessionItemId: null, attention: null, createdAt: at, updatedAt: at });
  });
  return held;
}

export function twoTurnReports(failed = false): World {
  const t = new Timeline({ startedAgo: 45 * 60 })
    .user(
      '# 执行计划\n按已经审过的方案实现历史记录抽屉，保留每条会话的恢复命令。提交前跑完单元测试，并在桌面和手机各截一张图检查布局。',
      { origin: 'execute' },
    )
    .started();
  for (let i = 0; i < 110; i++) t.tool(i % 8 === 0 ? 'Edit' : 'Read', `src/history/entries.ts · 第 ${i + 1} 项`);
  t.tool('Bash', 'pnpm test')
    .text(
      '功能和文档已提交。\n\n## 检查结果\n单元测试全部通过。\n\n## 截图\n屏幕锁定，截图失败。需要解锁屏幕后重新验证。',
    )
    .turnEnd('completed', { durationMs: 240000 });
  const first = t.items.at(-1)!.id;
  t.user('唤醒屏幕并做一次带截图的验证')
    .tool('Bash', 'caffeinate -u -t 1')
    .tool('Bash', 'screencapture drawer.png', 'error')
    .tool('Edit', '验证记录.md')
    .text('屏幕已唤醒，截图仍然失败。\n\n系统没有授予屏幕录制权限，只更新了验证记录。')
    .turnEnd('completed', { durationMs: 89000 });
  const second = t.items.at(-1)!.id;
  const title = '历史记录抽屉的实现与验证';
  const work = session({ name: 'execution', title, source: 'execute', busy: false });
  const held = scene({ title, run: { status: 'running', session: work } }, t);
  const issue = held.issues[0]!;
  const at = t.items.find((item) => item.id === first)!.createdAt;
  const ids = { file: () => 'fil_history', item: () => 'ii_history', version: () => 'iiv_history' };
  const file = holdFile(
    held,
    ids,
    { name: 'checks.log', mime: 'text/plain', text: '历史记录抽屉的单元测试全部通过。' },
    { issueId: ISSUE_ID, deviceId: DEVICE_ID, path: REPO + '/tmp/history/checks.log', at },
  );
  addVersion(held, ids, file, work.id, at);
  held.submissions = [
    {
      kind: 'artifacts',
      id: 'sub_history',
      number: 1,
      title: '历史记录抽屉的测试日志',
      sessionId: work.id,
      submittedAt: at,
      files: [refOf(held, file)],
    },
  ];
  work.report = {
    ...EMPTY_REPORT,
    at,
    error: null,
    status: 'reported',
    id: 'rep_history',
    verification: 'none',
    submissions: [{ id: 'sub_history', kind: 'artifacts', number: 1 }],
    development: 'done',
    conclusion: '历史记录抽屉已实现并提交，单元测试通过。屏幕锁定，未完成截图验证。',
    outcome: { attention: 'development_done' },
  };
  seedReport(held, work, first);
  if (failed) {
    work.report = { ...work.report, turnItemId: second, status: 'failed', error: 'Reporter 连接中断，请重试' };
    t.user('刚才为什么失败？').text('Reporter 连接中断。').turnEnd('completed');
  } else {
    work.report = {
      ...work.report,
      id: 'rep_docs',
      development: 'none',
      submissions: [],
      outcome: { attention: 'turn_end' },
      conclusion: '唤醒屏幕后仍缺少屏幕录制权限，截图验证未完成。这一回合只更新了验证记录。',
    };
    seedReport(held, work, second);
  }
  held.items[work.id] = t.items;
  work.turns = failed ? 3 : 2;
  work.lastSeq = t.lastSeq;
  issue.run.attention = { reason: 'turn_end', since: ago(30), note: null, reportId: failed ? null : 'rep_docs' };
  return held;
}
