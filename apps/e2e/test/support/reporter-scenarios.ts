import { createECDH, randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import type { Harness } from '../../src/harness.ts';
import { configureReporter } from '../../src/reporter.ts';
import { cliCredential, runCli, runCliAsync, sessionVariables } from '../../src/cli.ts';
import { sessionNote } from '../../src/session-note.ts';
import { DEFAULT_CLAUDE_DIR, findTranscript, readTranscript, toolUses, toolResults } from '../../src/transcript.ts';
import { checkTranscripts } from '../../src/transcript-check.ts';
import { waitFor } from '../../src/wait.ts';
import { solidPng } from '../../src/png.ts';
import type { Issue, Session } from '../../src/types.ts';

const RETIRED = '这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果';
const DONE = '--development done --verification none --conclusion "Development complete"';
const PASS = '--verification done --verdict pass --report tmp/report.md --conclusion "All checks passed"';
const writeReport = '用 Write 写 tmp/report.md，内容为：# 验证报告\n\n检查项（来源：Issue）：hello.txt 是 hi，满足。\n只写这份报告，然后结束，不运行 vibench。';
const development = '用 Write 写 hello.txt，内容为 hi，然后用 Bash 运行 git add hello.txt && git commit -m "Write hello"。不做验证，不调用 vibench，最后回复开发完成。';

/** Deliberately deterministic Reporter instructions: the real driver and CLI still do all the work. */
function reporter(branches: Record<string, string>): string {
  return [
    'You are a Reporter, not the working session. Session name: {{sessionName}}. Work directory: {{cwd}}.',
    ...Object.entries(branches).map(([name, flags]) => `If session name is ${name}, run exactly: {{cli}} report ${flags}`),
    'Run the matching command with Bash, then immediately end. No other tools. Do not write or run tests.',
  ].join('\n');
}

export function reporterScenarios(getHarness: () => Harness): void {
  const h = () => getHarness();
  const note = (scenario: string, data: unknown) => appendFileSync(join(h().run.logDir, 'notes.jsonl'), `${JSON.stringify({ scenario, data })}\n`);
  async function reported(id: string, afterId = 0): Promise<Session> {
    const end = await h().api.waitForTurnEnd(id, afterId);
    expect(end.outcome).toBe('completed');
    // Until the session settles, report can still describe the previous turn.
    const session = await h().api.waitForSession(id, 'Reporter completed for turn_end ' + end.id,
      s => s.report?.turnItemId === end.id && s.report.status !== 'reporting', 240_000);
    expect(session.report, JSON.stringify(session)).toMatchObject({ status: 'reported', error: null });
    return session;
  }
  async function nextTurn(id: string, text: string): Promise<Session> {
    const sent = await h().api.sendMessage(id, text);
    return reported(id, sent.id);
  }
  async function settled(issueId: string, reason: string): Promise<Issue> {
    return h().api.waitForIssue(issueId, reason, issue => {
      expect(issue.session?.report?.status, JSON.stringify(issue.session?.report)).not.toBe('failed');
      return issue.attention?.reason === reason;
    }, 240_000);
  }
  async function check(issue: Issue): Promise<void> {
    const result = await checkTranscripts(h().api, { agent: 'claude', claudeDirs: [DEFAULT_CLAUDE_DIR], runRoot: h().run.root, title: issue.title });
    note(issue.title, { transcripts: result });
    expect(result.failures, result.lines.join('\n')).toBe(0);
  }
  function sideIds(issueId: string): string[] {
    const db = new DatabaseSync(join(h().run.root, 'server.sqlite'), { readOnly: true });
    const rows = db.prepare("select id from sessions where issueId = ? and source = 'report' order by createdAt").all(issueId);
    db.close();
    return rows.map(row => String(row.id));
  }
  async function reset(): Promise<void> {
    await configureReporter(h().api);
    await h().api.ok('DELETE', '/api/prompts/verification');
    await h().api.ok('DELETE', '/api/prompts/review');
  }

  it('S19 Reporter 默认 Sonnet 找总结、补标题；工作会话只读 CLI；四个旧写入口停用；Reporter 隔离且不核对其 transcript', async () => {
    const start = Date.now();
    const project = await h().project('s19-reporter');
    try {
      await h().api.ok('PUT', '/api/side-agent-settings', { agent: 'claude', model: 'claude-sonnet-5-5', effort: null });
      await h().api.ok('DELETE', '/api/prompts/reporter');
      const created = await h().api.createIssue(project.id, { title: 'S19', description: '只规划：hello.txt 内容为 hi。用 ExitPlanMode 提交 plan，不要提问，不执行。', initialKind: 'planning', planMode: true, extraRequirements: '  保留空白\n不改其他文件', start: true });
      expect(created.startError).toBeNull();
      const planning = created.issue.session!;
      const request = await h().api.waitForItem(planning.id, 'request', { match: item => item.toolName === 'ExitPlanMode' });
      const plan = await h().api.waitForPlanVersion(created.issue.id, request);
      const review = { annotations: [], comment: '  再补一项：读取 hello.txt 验证内容。\n' };
      await h().api.revisePlan(created.issue.id, plan, review);
      const revised = await h().api.waitForItem(planning.id, 'request', { afterId: request.id, match: item => item.toolName === 'ExitPlanMode' });
      const latestPlan = await h().api.waitForPlanVersion(created.issue.id, revised);
      expect(latestPlan.version).toBe(2);
      const summary = '# S19 联调总结\n\n完成命令行联调准备，没有开发工作。\n';
      const prompt = `用 Write 写 kb/sessions/s19.md，逐字内容：\n${summary}\n这是会话总结，不是产物。写完最后回复总结的路径，结束回合。`;
      const added = await h().api.createSession(created.issue.id, { name: 'write-up', goal: '写会话总结', templateId: 'blank', prompt, interrupt: true });
      expect(added.startError).toBeNull();
      await reported(added.issue.session!.id);
      // Application triggers an independent Dispatcher read; reported does not mean it finished.
      const writer = await h().api.waitForSession(added.issue.session!.id, 'summary read completed',
        s => s.summary?.status === 'found' || s.summary?.status === 'failed');
      expect(writer.summary).toMatchObject({ status: 'found', path: 'kb/sessions/s19.md', text: summary, firstSentence: 'S19 联调总结' });
      expect.soft(writer.title, '默认 Reporter 必须补齐空标题').toBeTruthy();
      expect((await h().api.issueItems(created.issue.id)).filter(i => i.type === 'artifact')).toEqual([]);
      const usageLines = writer.sessionNote!.split('\n').filter(line => line.startsWith(`${h().cli} `));
      expect(usageLines.length).toBeGreaterThan(0);
      for (const line of usageLines) {
        expect(line.slice(h().cli.length + 1)).not.toMatch(/^(handoff|report|artifact upload|verification submit)(\s|$)/);
      }
      expect(writer.sessionNote).not.toContain('Self-verification');
      const side = sideIds(created.issue.id);
      expect(side).toHaveLength(1);
      const reporterRecord = (await h().api.sessionRecord(side[0]!))!;
      expect(reporterRecord).toMatchObject({ launch: { permissions: 'read_with_cli' } });
      expect(reporterRecord.launch.mcpServers ?? []).toEqual([]);
      expect(reporterRecord.transcriptPath).toBeTruthy();
      const reporterEntries = readTranscript(reporterRecord.transcriptPath!);
      const calls = toolUses(reporterEntries);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every(({ name }) => ['Bash', 'Glob', 'Grep', 'Read'].includes(name))).toBe(true);
      expect(reporterEntries.some(entry => entry.message?.model?.includes('sonnet'))).toBe(true);
      note('S19 reporter', { writer, reporterTools: calls.map(({ name }) => name) });
      // A pure chat turn ends directly, without another Reporter or verification session.
      const sentChat = await h().api.sendMessage(writer.id, '这是一条追加的消息。只回复：好。不要调用工具或修改文件。');
      await h().api.waitForTurnEnd(writer.id, sentChat.id);
      const afterChat = await settled(created.issue.id, 'turn_end');
      expect(sideIds(created.issue.id)).toEqual(side);
      expect(afterChat.sessions.map(s => s.source)).toEqual(['start', 'manual']);
      const reportCommands = [];
      for (const id of sideIds(created.issue.id)) {
        const record = (await h().api.sessionRecord(id))!;
        const commands = toolUses(readTranscript(record.transcriptPath!))
          .filter(({ name }) => name === 'Bash')
          .map(({ input }) => input.command)
          .filter((command): command is string => typeof command === 'string' && command.includes(' report '));
        for (const command of commands) {
          expect(command.startsWith(`${h().cli} report `), command).toBe(true);
          reportCommands.push(command);
        }
      }
      expect(reportCommands.length).toBeGreaterThanOrEqual(1);
      note('S19 chat and direct Reporter commands', { afterChat, sideIds: sideIds(created.issue.id), reportCommands });
      // Keep the default Reporter and automatic verification: file delivery must not start verification.
      const zipProject = await h().project('s19-zip');
      const delivery = await h().api.createIssue(zipProject.id, {
        title: 'S19 ZIP delivery', verificationMode: 'auto', start: true,
        description: '只生成给人阅读的交付文件：用 Write 写 tmp/delivery/README.txt，内容为「这是一份交付说明」。用 Bash 把它打包为 tmp/delivery.zip。最终交付物是这个 ZIP，请在最后回复完整路径。不要修改项目代码或配置，不做开发、不做验证、不提交，不调用 vibench。',
      });
      expect(delivery.startError).toBeNull();
      const delivered = await reported(delivery.issue.session!.id);
      // The HTTP report view exposes only status/conclusion; inspect persisted classification read-only.
      const reportDb = new DatabaseSync(join(h().run.root, 'server.sqlite'), { readOnly: true });
      const deliveryReports = reportDb.prepare("select development, verification from session_reports where sessionId = ? and status = 'applied'").all(delivered.id);
      reportDb.close();
      expect(deliveryReports).toEqual([{ development: 'none', verification: 'none' }]);
      const deliveryIssue = await settled(delivery.issue.id, 'turn_end');
      expect(deliveryIssue.verificationMode).toBe('auto');
      expect(deliveryIssue.sessions.map(s => s.source)).toEqual(['start']);
      expect(await h().api.submissions(delivery.issue.id, 'verification')).toEqual([]);
      const deliveryItems = await h().api.issueItems(delivery.issue.id);
      expect(deliveryItems.some(item => item.type === 'artifact' && item.name === 'delivery.zip')).toBe(true);
      await check(deliveryIssue);
      note('S19 ZIP delivery', { delivered, deliveryReports, deliveryIssue, deliveryItems, sideIds: sideIds(delivery.issue.id) });
      await configureReporter(h().api);
      const commands = ['issue', 'issues', 'sessions', 'session 2', 'session 2 --messages 10', 'plan', `plan --version ${plan.version}`];
      const cliSession = await h().api.createSession(created.issue.id, { name: 'cli', goal: 'CLI 核对', templateId: 'blank', prompt: `依次用 Bash 执行以下命令，每条单独一次调用，原样运行，不要合并、加参数、管道或重定向，不做其他事：\n${commands.map(c => `${h().cli} ${c} --json`).join('\n')}\n最后只回复完成。` });
      const cliId = cliSession.issue.session!.id;
      const coding = await reported(cliId);
      const native = readTranscript(findTranscript(coding.agentSessionId!)!);
      const results = toolResults(native);
      for (const args of commands) {
        const command = `${h().cli} ${args} --json`;
        const use = toolUses(native).find(u => u.name === 'Bash' && u.input.command === command);
        expect(use, command).toBeDefined();
        const result = results.find(r => r.toolUseId === use!.id)!;
        expect(result.isError, result.text).toBe(false);
        const expected = await runCliAsync(h().run, h().cli, [...args.split(' '), '--json'], sessionVariables(h().server.url, h().server.secret, cliId));
        expect(expected.code, expected.stderr).toBe(0);
        const actualJson = JSON.parse(result.text);
        const expectedJson = JSON.parse(expected.stdout);
        if (args === 'issues') {
          // The CLI read during work. Match its revision to the pushed issue before comparing
          // with the later CLI read, when the Reporter has already raised attention.
          const working = h().push.messages
            .filter(({ data }) => data.type === 'issue.updated')
            .map(({ data }) => data.issue as Issue)
            .find(i => i.session?.id === cliId && i.revision === actualJson[0]?.updatedAt);
          expect(working).toMatchObject({ status: 'running', attention: null });
          expect(expectedJson).toMatchObject([{ attention: 'turn_end' }]);
          expectedJson[0] = { ...expectedJson[0], attention: null, updatedAt: working!.revision };
        }
        expect(actualJson).toEqual(expectedJson);
        if (args === 'plan') expect(actualJson).toMatchObject({ version: 2, versions: [{ version: 1, comment: review.comment }, { version: 2 }] });
        if (args === `plan --version ${plan.version}`) expect(actualJson).toMatchObject({ version: 1, content: (await h().api.itemVersion(created.issue.id, plan)).content });
        if (args === 'session 2') expect(actualJson).toMatchObject({ prompt, summary: { text: summary }, report: { conclusion: expect.any(String) } });
      }
      expect(runCli(h().run, h().cli, ['issue']).code).toBe(1);
      for (const route of ['handoff', 'submissions', 'reviews', 'artifacts']) {
        const response = await fetch(`${h().server.url}/agent/v1/${route}`, { method: 'POST', headers: { 'X-Vibench-Session': cliId, Authorization: `Bearer ${cliCredential(h().server.secret, cliId)}` }, body: 'invalid body must not be read' });
        expect(response.status, route).toBe(410);
        expect(await response.json()).toMatchObject({ error: { code: 'command_retired', message: RETIRED } });
      }
      const issue = await h().api.issue(created.issue.id);
      expect(issue.sessions.map(s => s.source)).toEqual(['start', 'manual', 'manual']);
      await check(issue);
      note('S19', { ms: Date.now() - start, writer, sideIds: sideIds(issue.id) });
    } finally { await reset(); }
  });

  it('S20 自动验证：done/none → verification → needs_user；两条待确认、唯一推送、不再开会话；整理中输入作废', async () => {
    const start = Date.now();
    const project = await h().project('s20-reporter');
    const endpoint = 'https://fcm.googleapis.com/fcm/send/s20-reporter';
    try {
      const keys = createECDH('prime256v1'); keys.generateKeys();
      await h().api.ok('POST', '/api/push/subscriptions', { endpoint, keys: { p256dh: keys.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') }, name: 'S20' });
      const template = 'Issue {{issueId}}，执行会话 {{requesterName}}；记录 {{requesterTranscript}}；目录 {{workdir}}；第 {{verificationNumber}} 次验证。\n' + writeReport;
      await h().api.ok('PUT', '/api/prompts/verification', { content: template });
      await configureReporter(h().api, reporter({ default: DONE, verification: '--verification done --verdict needs_user --report tmp/report.md --confirm "请确认麦克风" --confirm "请确认真机显示" --conclusion "两项需真人确认"' }));
      const { issue, startError } = await h().api.createIssue(project.id, { title: 'S20', description: development, verificationMode: 'auto', verificationEffort: 'medium', start: true });
      expect(startError).toBeNull();
      const final = await settled(issue.id, 'verification_needs_user');
      expect(final).toMatchObject({ status: 'pending_acceptance' });
      const categories = await h().api.ok<{ categories: { id: string; type: string }[] }>('GET', `/api/projects/${project.id}/categories`);
      expect(categories.categories.find(c => c.id === final.categoryId)?.type).toBe('in_review');
      expect(final.sessions.map(s => s.source)).toEqual(['start', 'verification']);
      const work = final.sessions[0]!; const verification = final.sessions[1]!;
      expect(verification).toMatchObject({ previousSessionId: work.id, effort: 'medium', agent: 'claude' });
      const record = (await h().api.sessionRecord(work.id))!.transcriptPath!;
      const rendered = template.replaceAll('{{issueId}}', issue.id).replaceAll('{{requesterName}}', 'default').replaceAll('{{requesterTranscript}}', record).replaceAll('{{workdir}}', project.path).replaceAll('{{verificationNumber}}', '1');
      expect((await h().api.items(verification.id)).find(i => i.kind === 'user_message')).toMatchObject({ origin: 'verification', text: rendered });
      const verifications = await h().api.submissions(issue.id, 'verification');
      expect(verifications).toHaveLength(1);
      expect(verifications[0]).toMatchObject({ number: 1, sessionId: verification.id, verdict: 'needs_user', confirmItems: ['请确认麦克风', '请确认真机显示'], report: { name: 'verification-report.md', stored: true, artifact: null }, files: [] });
      // The report is a file of the verification, not an item of the issue.
      expect(await h().api.issueItems(issue.id)).toEqual([]);
      const reportFile = await h().api.file(issue.id, verifications[0]!.report!.id);
      expect(reportFile.status).toBe(200);
      expect(reportFile.bytes.toString()).toContain('# 验证报告');
      const notification = await waitFor('final needs_user notification', () => h().pushSink.to(endpoint).find(p => p.envelope.notice.issue?.id === issue.id));
      expect(notification.envelope.notice.issue.attention.reason).toBe('verification_needs_user');
      expect(notification.envelope.notice.issue.session.verification).toMatchObject({ number: 1, confirmCount: 2 });
      expect(h().pushSink.to(endpoint).filter(p => p.envelope.notice.issue?.id === issue.id)).toHaveLength(1);
      await check(final);

      // Catch the next Reporter at reporting, before its first tool can finish; a new input invalidates it.
      await configureReporter(h().api);
      // The needs_user issue still holds its project's main branch.
      const cancelProject = await h().project('s20-cancel');
      const cancel = await h().api.createIssue(cancelProject.id, { title: 'S20-cancel', description: '用 Bash 运行 echo ready，然后只回复准备好了。', start: true });
      expect(cancel.startError).toBeNull();
      expect(cancel.issue.session).toBeTruthy();
      const id = cancel.issue.session!.id;
      // The side session is created after the reporting preflight.
      const sideId = await waitFor('first S20-cancel Reporter', () => sideIds(cancel.issue.id)[0]);
      expect((await h().api.session(id)).report?.status).toBe('reporting');
      await nextTurn(id, '用 Bash 运行 sleep 8，然后只回复新回合结束。');
      await settled(cancel.issue.id, 'turn_end');
      const activities = await h().api.activities(cancel.issue.id);
      expect(activities.filter(a => a.attention !== null)).toHaveLength(1);
      const cancelledSide = await h().api.waitForSession(sideId, 'old Reporter stopped', s => s.status === 'ended');
      expect(cancelledSide.status).toBe('ended');
      note('S20', { ms: Date.now() - start, verifications, notification: notification.envelope, cancelledSide, activities });
    } finally { await reset(); }
  });

  it('S21 不验证仍应用自我验证 pass；证据是提交的文件、mockup 按内容增版、纯回复不建提交', async () => {
    const start = Date.now(); const project = await h().project('s21-reporter');
    try {
      writeFileSync(join(project.path, 'home.png'), solidPng([20, 80, 120], 8));
      const evidence = `${PASS} --evidence home.png`;
      await configureReporter(h().api, reporter({ default: `--development done ${evidence}` }));
      const { issue, startError } = await h().api.createIssue(project.id, { title: 'S21', description: `用 Write 写 hello.txt，内容为 hi。读取 hello.txt，确认是 hi。然后${writeReport}`, verificationMode: 'off', start: true });
      expect(startError).toBeNull();
      const final = await settled(issue.id, 'verification_passed');
      expect(final.sessions).toHaveLength(1);
      expect(final.status).toBe('pending_acceptance');
      const id = final.session!.id;
      expect(final.session!.sessionNote).toBe(sessionNote(project, issue, { name: 'default', title: 'S21' }, [], h().cli));
      const first = await h().api.submissions(issue.id, 'verification');
      expect(first).toHaveLength(1);
      await configureReporter(h().api, reporter({ default: `--development done ${evidence} --artifact mockup.html --title "设计稿"` }));
      await nextTurn(id, '用 Write 写 mockup.html，内容为 <h1>one</h1>。不改报告和 home.png，结束回合。');
      const second = await h().api.submissions(issue.id, 'verification');
      expect(second.map(a => a.number)).toEqual([1, 2]);
      // Evidence is a file of each verification, a new one every time, never an item of the issue.
      for (const verification of second) expect(verification.files).toEqual([expect.objectContaining({ name: 'home.png', artifact: null })]);
      expect(second[0]!.files[0]!.id).not.toBe(second[1]!.files[0]!.id);
      expect((await h().api.issueItems(issue.id)).map(i => [i.type, i.name])).toEqual([['artifact', 'mockup.html']]);
      const artifacts = () => h().api.submissions(issue.id, 'artifacts');
      const initialArtifacts = await artifacts();
      expect(initialArtifacts).toMatchObject([{ number: 1, title: '设计稿', files: [{ name: 'mockup.html', artifact: { version: 1 } }] }]);
      await configureReporter(h().api, reporter({ default: '--development none --verification none --artifact mockup.html --title "设计稿" --conclusion "Mockup updated"' }));
      await nextTurn(id, '用 Write 把 mockup.html 改成 <h1>two</h1>，然后结束。');
      let items = await h().api.issueItems(issue.id);
      const mockup = items.find(i => i.type === 'artifact')!;
      expect(mockup.versions.map(v => v.version)).toEqual([1, 2]);
      expect((await artifacts()).map(a => a.number)).toEqual([1, 2]);
      // The same file (same hash) offered again adds no version, and no submission when nothing changed.
      await nextTurn(id, '用 Read 读 mockup.html，只回复好，不修改文件。');
      expect(await artifacts()).toHaveLength(2);
      await configureReporter(h().api);
      const beforeChat = sideIds(issue.id);
      const chat = await h().api.sendMessage(id, '只回复收到，不调用工具、不修改文件。');
      await h().api.waitForTurnEnd(id, chat.id);
      await settled(issue.id, 'turn_end');
      expect(sideIds(issue.id)).toEqual(beforeChat);
      items = await h().api.issueItems(issue.id);
      expect(items.filter(i => i.type === 'artifact')).toHaveLength(1);
      expect(items.find(i => i.type === 'artifact')!.versions).toHaveLength(2);
      expect(await artifacts()).toHaveLength(2);
      await check(issue);
      note('S21', { ms: Date.now() - start, first, second, items });
    } finally { await reset(); }
  });

  it('S22 每轮一次：default → review report → verification → pass；再次 done 不接力，新 manual 开新轮', async () => {
    const start = Date.now(); const project = await h().project('s22-reporter');
    try {
      await h().api.ok('PUT', '/api/prompts/review', { content: '用 Read 读 hello.txt，用 Write 写 tmp/review.md，内容为 # Code Review\n\nhello.txt 是 hi，没有发现。然后结束，不调用 vibench。' });
      await h().api.ok('PUT', '/api/prompts/verification', { content: writeReport });
      const prompt = reporter({ default: DONE, rework: DONE, review: '--verification none --review-report tmp/review.md --conclusion "Review complete"', verification: PASS });
      await configureReporter(h().api, prompt);
      const { issue, startError } = await h().api.createIssue(project.id, { title: 'S22', description: development, autoReview: true, verificationMode: 'auto', reviewEffort: 'medium', verificationEffort: 'low', start: true });
      expect(startError).toBeNull();
      const first = await settled(issue.id, 'verification_passed');
      expect(first.sessions.map(s => s.source)).toEqual(['start', 'review', 'verification']);
      expect(first.sessions[1]).toMatchObject({ previousSessionId: first.sessions[0]!.id, effort: 'medium' });
      expect(first.sessions[2]).toMatchObject({ previousSessionId: first.sessions[1]!.id, effort: 'low' });
      const reviews = await h().api.submissions(issue.id, 'review');
      expect(reviews).toHaveLength(1);
      expect(reviews[0]).toMatchObject({ number: 1, sessionId: first.sessions[1]!.id, report: { name: 'review-report.md' } });
      // This verification session only says development is done; it did no new checks.
      // Verification sources reject --development, so this is expressed by none + conclusion.
      await configureReporter(h().api, reporter({ verification: '--verification none --conclusion "Development complete; no new checks"' }));
      await nextTurn(first.session!.id, '再次读取 hello.txt，只回复开发已经完成。');
      const repeated = await settled(issue.id, 'verification_missing');
      expect(repeated.sessions).toHaveLength(3);
      await configureReporter(h().api, prompt);
      await h().api.ok('PATCH', `/api/issues/${issue.id}`, { reviewEffort: 'low', expectedRevision: repeated.revision });
      expect((await h().api.session(first.sessions[1]!.id)).effort).toBe('medium');
      const rework = await h().api.createSession(issue.id, { name: 'rework', goal: '读 hello.txt', templateId: 'rework', prompt: '用 Read 读 hello.txt，只回复开发完成，不做验证。' });
      expect(rework.startError).toBeNull();
      const second = await h().api.waitForIssue(issue.id, 'second round passed', i => i.sessions.length === 6 && i.attention?.reason === 'verification_passed', 240_000);
      expect(second.sessions.map(s => s.source)).toEqual(['start', 'review', 'verification', 'manual', 'review', 'verification']);
      expect(second.sessions[4]).toMatchObject({ previousSessionId: rework.issue.session!.id, effort: 'low' });
      expect(second.sessions[5]!.previousSessionId).toBe(second.sessions[4]!.id);
      // 第 N 次 counts over the issue: the second round's Code Review and verification are both #2.
      expect((await h().api.submissions(issue.id, 'review')).map(r => [r.number, r.sessionId])).toEqual([[1, second.sessions[1]!.id], [2, second.sessions[4]!.id]]);
      expect((await h().api.submissions(issue.id, 'verification')).map(a => [a.number, a.sessionId])).toEqual([[1, second.sessions[2]!.id], [2, second.sessions[5]!.id]]);
      expect(second.sessions[4]!.review?.number).toBe(2);
      expect(second.sessions[5]!.verification?.number).toBe(2);
      await check(second);
      note('S22', { ms: Date.now() - start, first, second, reviews });
    } finally { await reset(); }
  }, 480_000);
}
