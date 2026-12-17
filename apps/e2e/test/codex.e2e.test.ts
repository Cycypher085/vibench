import { afterAll, beforeAll, expect, it } from 'vitest';
import { appendFileSync, existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { Harness, MAIN_DISPATCHER } from '../src/harness.ts';
import { CODEX_CONFIG, codexUserTexts, isolatedCodexHome, startWithAgent } from '../src/codex.ts';
import { waitFor } from '../src/wait.ts';
import { killServer, relaunchServer } from '../src/server.ts';
import { DEFAULT_CLAUDE_DIR, readTranscript, userTexts } from '../src/transcript.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import { executionPrompt as composeExecutionPrompt } from '../src/plan-review.ts';
import { e2eSelection } from '../src/selection.ts';
let h: Harness;
const { codex: enabled, crossAgent } = e2eSelection();
beforeAll(async () => {
  if (!enabled) return;
  h = await Harness.start();
  const home = isolatedCodexHome(h.run);
  await h.restartMainDispatcher({ env: { CODEX_HOME: home } });
}, 60000);
afterAll(async () => {
  if (!h) return;
  const pids = readFileSync(join(h.run.root, 'pids'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => Number(line.split(' ')[0]));
  const root = h.run.root;
  const cleanup = await h.teardown();
  writeFileSync(join(h.run.logDir, 'cleanup.json'), JSON.stringify(cleanup, null, 2));
  writeFileSync(
    join(h.run.logDir, 'resources.json'),
    JSON.stringify({ root, pids, rootRemoved: !existsSync(root) }, null, 2),
  );
  expect(existsSync(root)).toBe(false);
  expect(cleanup.remaining).toEqual([]);
}, 60000);
it.skipIf(!crossAgent)(
  'C1: binary + real server Codex question, exact answer, plan revision, execution and restart',
  async () => {
    const directory = await h.api.ok<any>('GET', `/api/devices/${MAIN_DISPATCHER}/agents`);
    expect(directory.agents.find((a: any) => a.agent === 'codex').inspection.authenticated).toBe(true);
    const project = await h.project('codex-plan');
    // No "don't write yet" here: Codex plan mode already forbids writes, and the planner copies such a line into
    // the plan, which the executing Agent then obeys (Q, 2026-10-22). executeSelected checks planning wrote nothing.
    const { issue } = await h.api.createIssue(project.id, {
      title: 'Codex P2',
      description:
        '  Plan creating exactly one plain text file hello.txt. First use request_user_input once to ask which greeting text to write, offer HELLO or HI. After that answer, produce the final plan without any more questions. All implementation decisions are fixed: just hello.txt in repository root, no CLI, no code, no tests.\n',
      initialKind: 'planning', planMode: true,
    });
    const started = await startWithAgent(h.api, h.run, project, issue, CODEX_CONFIG);
    expect(started.startError).toBeNull();
    const id = started.issue.session!.id;
    const question = await waitFor(
      'Codex question',
      async () => (await h.api.items(id)).find((i) => i.kind === 'request' && i.request?.kind === 'question'),
      { timeoutMs: 120000 },
    );
    if (question.kind !== 'request' || question.request?.kind !== 'question') throw Error('question');
    const q = question.request.questions![0]!;
    await h.api.answer(id, question.requestId, { answers: [{ question: q.id, labels: [], custom: '  HELLO, P2\n' }] });
    const plan = await waitFor(
      'Codex plan',
      async () =>
        (await h.api.items(id)).find(
          (i) => i.kind === 'request' && i.request?.kind === 'plan' && i.state === 'pending',
        ),
      { timeoutMs: 120000 },
    );
    expect(plan.kind).toBe('request');
    const nativeBefore = (await h.api.session(id)).agentSessionId;
    await restartDispatcher();
    // Codex is waiting on the plan review, so the server keeps the session paused; the revision resumes it.
    await waitFor(
      'Codex paused session',
      async () => {
        const s = await h.api.session(id);
        return s.status === 'interrupted' && s.paused === true && s;
      },
      { timeoutMs: 30000 },
    );
    expect((await h.api.session(id)).agentSessionId).toBe(nativeBefore);
    expect(await h.api.session(id)).toMatchObject({ ...CODEX_CONFIG, observedModel: CODEX_CONFIG.model });
    const items = await h.api.issueItems(issue.id);
    const item = items[0]!;
    const v = item.versions.at(-1)!;
    await h.api.revisePlan(
      issue.id,
      { issueItemId: item.id, version: v.version },
      { annotations: [], comment: '  Keep the plan minimal. Use only hello.txt; no CLI or tests.\n' },
    );
    await waitFor(
      'revised Codex plan',
      async () => {
        const versions = (await h.api.issueItems(issue.id))[0]!.versions;
        return versions.length >= 2 && versions;
      },
      { timeoutMs: 120000 },
    );
    const selected = await h.api.itemVersion(issue.id, { issueItemId: item.id, version: 2 });
    const planningPath = await recordOf(id);
    await executeSelected(
      issue.id,
      selected,
      planningPath,
      { agent: 'claude', model: 'claude-sonnet-5', effort: 'high' },
      'Codex → Claude',
    );
    await auditTranscripts(issue.id, 'C1', ['codex', 'claude']);
    console.log('Codex P3 verified', h.run.logDir);
  },
  360000,
);

async function recordOf(sessionId: string): Promise<string> {
  return waitFor(`session ${sessionId} native record path`, async () => (await h.api.sessionRecord(sessionId))?.transcriptPath);
}

async function restartDispatcher(signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') {
  await h.restartMainDispatcher({ signal, env: { CODEX_HOME: join(h.run.root, 'codex-home') } });
}
// Reuse the native turns each scenario already paid for; only poll briefly for rollout flushing.
async function auditTranscripts(issueId: string, label: string, agents: ('claude' | 'codex')[]) {
  const issue = await h.api.issue(issueId);
  const evidence = {
    issue,
    versions: await h.api.issueItems(issueId),
    sessions: await Promise.all(
      issue.sessions.map(async (session) => ({
        session,
        items: await h.api.items(session.id),
      })),
    ),
  };
  writeFileSync(join(h.run.logDir, `${label}-http.json`), JSON.stringify(evidence, null, 2));
  for (const agent of agents) {
    await waitFor(
      `${label} ${agent} native transcript check`,
      async () => {
        const report = await checkTranscripts(h.api, {
          agent,
          title: issue.title,
          claudeDirs: [DEFAULT_CLAUDE_DIR],
          codexHome: join(h.run.root, 'codex-home'),
          runRoot: h.run.root,
        });
        writeFileSync(join(h.run.logDir, `${label}-check-${agent}.txt`), report.lines.join('\n') + '\n');
        return report.failures === 0 && report;
      },
      { timeoutMs: 5000, describe: () => readFileSync(join(h.run.logDir, `${label}-check-${agent}.txt`), 'utf8') },
    );
  }
}
async function executeSelected(
  issueId: string,
  selected: import('../src/types.ts').IssueItemVersionDetail,
  sourcePath: string,
  config: import('../src/codex.ts').AgentConfig,
  title: string,
) {
  const before = await h.api.issue(issueId);
  const prompt = composeExecutionPrompt(selected.content, sourcePath);
  const project = (await h.api.projects()).find((project) => project.id === before.projectId)!;
  const artifact = title === 'Codex low → medium' ? 'effort.txt' : 'hello.txt';
  // Planning must not have written it: the file found after execution is the execution session's.
  expect(existsSync(join(project.path, artifact))).toBe(false);
  const started = await h.api.executePlan(issueId, selected, config);
  expect(started.startError).toBeNull();
  const id = started.issue.session!.id;
  expect(started.issue.id).toBe(issueId);
  expect(started.issue.sessions).toHaveLength(before.sessions.length + 1);
  expect(started.issue.session).toMatchObject({
    ...config,
    issueId,
    previousSessionId: selected.sessionId,
    planMode: false,
  });
  expect(started.version).toMatchObject({
    id: selected.id,
    version: selected.version,
    state: 'executed',
    executionSessionId: id,
  });
  expect(started.issue).toMatchObject({ agent: before.agent, model: before.model, effort: before.effort });
  await waitFor(
    title + ' completed',
    async () => (await h.api.items(id)).some((i) => i.kind === 'turn_end' && i.outcome === 'completed'),
    { timeoutMs: 120000 },
  );
  const session = await h.api.session(id);
  expect(session).toMatchObject({ ...config, observedModel: config.model });
  expect(session.agentSessionId).not.toBe(before.session!.agentSessionId);
  // Stopped, not closed: since M1 an earlier session can be resumed.
  expect(await h.api.session(selected.sessionId!)).toMatchObject({
    status: 'ended',
    endReason: 'stopped',
    canResume: true,
  });
  expect((await h.api.itemVersion(issueId, selected)).content).toBe(selected.content);
  const path = await recordOf(id);
  await waitFor(
    title + ' native first input',
    () => (config.agent === 'codex' ? codexUserTexts(path) : userTexts(readTranscript(path)))[0] === prompt,
    { timeoutMs: 5000 },
  );
  const rows = readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  if (config.agent === 'codex')
    expect(
      rows.some(
        (row) =>
          row.type === 'turn_context' && row.payload.model === config.model && row.payload.effort === config.effort,
      ),
    ).toBe(true);
  else
    expect(
      rows.some(
        (row) => row.type === 'assistant' && row.message?.model === config.model && row.effort === config.effort,
      ),
    ).toBe(true);
  expect(existsSync(sourcePath)).toBe(true);
  const artifactDir = join(h.run.logDir, 'execution-artifacts', id);
  mkdirSync(artifactDir, { recursive: true });
  expect(existsSync(join(project.path, artifact))).toBe(true);
  copyFileSync(join(project.path, artifact), join(artifactDir, artifact));
  appendFileSync(
    join(h.run.logDir, 'notes.jsonl'),
    JSON.stringify({
      name: 'selected-plan-executed',
      title,
      issueId,
      version: selected.version,
      planningSessionId: selected.sessionId,
      executionSessionId: id,
      config,
      sourcePath,
      transcriptPath: path,
    }) + '\n',
  );
}

it.skipIf(!enabled)(
  'C2: strong kill while working, original-thread recovery, server restart and replay uniqueness',
  async () => {
    const project = await h.project('codex-recovery');
    const { issue } = await h.api.createIssue(project.id, {
      title: 'Codex recovery',
      description:
        'Run sleep 20 once. After it finishes say RECOVERED. If interrupted do not repeat the sleep; simply say RECOVERED.',
    });
    const started = await startWithAgent(h.api, h.run, project, issue, CODEX_CONFIG);
    expect(started.startError).toBeNull();
    const id = started.issue.session!.id;
    await waitFor(
      'tool running',
      async () => (await h.api.items(id)).some((i) => i.kind === 'tool_call' && i.state === 'running'),
      { timeoutMs: 60000 },
    );
    const native = (await h.api.session(id)).agentSessionId;
    await restartDispatcher('SIGKILL');
    await waitFor(
      'automatic continued turn',
      async () => (await h.api.items(id)).some((i) => i.kind === 'turn_end' && i.outcome === 'completed'),
      { timeoutMs: 120000 },
    );
    expect((await h.api.session(id)).agentSessionId).toBe(native);
    expect(await h.api.session(id)).toMatchObject({ ...CODEX_CONFIG, observedModel: CODEX_CONFIG.model });
    const count = (await h.api.items(id)).length;
    await h.api.sendMessage(id, 'Run sleep 3, then reply SERVER_REPLAY exactly.');
    await killServer(h.server);
    await new Promise((r) => setTimeout(r, 7000));
    await relaunchServer(h.run, h.server);
    await h.api.waitForDevice(MAIN_DISPATCHER, true);
    await waitFor(
      'outbox replay',
      async () =>
        (await h.api.items(id))
          .slice(count)
          .some((i) => i.kind === 'assistant_text' && i.text.includes('SERVER_REPLAY')),
      { timeoutMs: 60000 },
    );
    const items = await h.api.items(id);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect((await h.api.session(id)).agentSessionId).toBe(native);
    expect(await h.api.session(id)).toMatchObject({ ...CODEX_CONFIG, observedModel: CODEX_CONFIG.model });
    await auditTranscripts(issue.id, 'C2', ['codex']);
  },
  240000,
);

it.skipIf(!enabled)(
  'C3: question survives strong kill; detached answer resumes the same thread',
  async () => {
    const project = await h.project('codex-detached');
    const { issue } = await h.api.createIssue(project.id, {
      title: 'Codex detached question',
      description:
        'Ask exactly one request_user_input question: choose HELLO or HI as the text for hello.txt. Then produce a final plan for only that file. Do not write files.',
      initialKind: 'planning', planMode: true,
    });
    const started = await startWithAgent(h.api, h.run, project, issue, CODEX_CONFIG);
    expect(started.startError).toBeNull();
    const id = started.issue.session!.id;
    const question = await waitFor(
      'native question',
      async () => (await h.api.items(id)).find((i) => i.kind === 'request' && i.request?.kind === 'question'),
      { timeoutMs: 120000 },
    );
    if (question.kind !== 'request') throw Error();
    const native = (await h.api.session(id)).agentSessionId;
    await restartDispatcher('SIGKILL');
    // Codex is waiting on the answer, so the server keeps the session paused; the answer resumes it.
    await waitFor(
      'paused question',
      async () => {
        const s = await h.api.session(id);
        return s.status === 'interrupted' && s.paused === true;
      },
      { timeoutMs: 30000 },
    );
    expect((await h.api.session(id)).agentSessionId).toBe(native);
    await h.api.answer(id, question.requestId, {
      answers: [{ question: question.request!.questions![0]!.id, labels: [], custom: '  HI, detached\n' }],
    });
    await waitFor(
      'detached plan',
      async () => (await h.api.items(id)).some((i) => i.kind === 'request' && i.request?.kind === 'plan'),
      { timeoutMs: 120000 },
    );
    expect((await h.api.session(id)).agentSessionId).toBe(native);
    const path = await recordOf(id);
    expect(codexUserTexts(path).some((t) => t.includes('  HI, detached\n'))).toBe(true);
    await auditTranscripts(issue.id, 'C3', ['codex']);
  },
  240000,
);

it.skipIf(!crossAgent)(
  'C4: selected Claude plan version crosses to Codex byte-for-byte',
  async () => {
    const project = await h.project('claude-to-codex');
    const { issue } = await h.api.createIssue(project.id, {
      title: 'Claude source plan',
      description:
        'Plan creating just hello.txt containing HELLO. Do not ask questions. Write the plan and call ExitPlanMode; do not implement. In this review workflow, feedback returned from a denied ExitPlanMode call is my requested revision: follow that feedback, update the plan file, and call ExitPlanMode again without asking for confirmation.',
      initialKind: 'planning', planMode: true,
      start: true,
    });
    const item = await waitFor('Claude plan v1', async () => (await h.api.issueItems(issue.id))[0], {
      timeoutMs: 120000,
    });
    await h.api.revisePlan(
      issue.id,
      { issueItemId: item.id, version: 1 },
      {
        annotations: [],
        comment: 'Use hello.txt containing HI instead. No questions. Produce the revised plan and call ExitPlanMode.',
      },
    );
    await waitFor('Claude plan v2', async () => (await h.api.issueItems(issue.id))[0]!.versions.length === 2, {
      timeoutMs: 120000,
    });
    const selected = await h.api.itemVersion(issue.id, { issueItemId: item.id, version: 2 });
    const path = await recordOf(issue.session!.id);
    await executeSelected(issue.id, selected, path, CODEX_CONFIG, 'Claude → Codex');
    await auditTranscripts(issue.id, 'C4', ['claude', 'codex']);
  },
  300000,
);

it.skipIf(!enabled)(
  'C5: same-agent effort override executes the selected plan without changing issue defaults',
  async () => {
    const project = await h.project('codex-effort');
    const started = await h.api.createIssue(project.id, {
      title: 'Codex effort override',
      description: 'Produce a final plan for creating only effort.txt containing EFFORT_OK. No questions.',
      initialKind: 'planning', planMode: true,
      start: true,
      ...CODEX_CONFIG,
    });
    expect(started.startError).toBeNull();
    const { issue } = started;
    const item = await waitFor('Codex effort plan', async () => (await h.api.issueItems(issue.id))[0], {
      timeoutMs: 120000,
    });
    const selected = await h.api.itemVersion(issue.id, { issueItemId: item.id, version: 1 });
    const path = await recordOf(issue.session!.id);
    await executeSelected(issue.id, selected, path, { ...CODEX_CONFIG, effort: 'medium' }, 'Codex low → medium');
    await auditTranscripts(issue.id, 'C5', ['codex']);
  },
  240000,
);
