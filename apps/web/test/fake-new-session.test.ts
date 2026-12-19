import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CreateSessionInput } from '../src/lib/api/types.ts';
import { draft } from '../src/storybook/scenes/turns.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { ago, DEVICE_ID, ISSUE_ID, issue, REPO, session, world } from '../src/storybook/fixtures.ts';
import { planNamingArtifacts } from '../src/storybook/scenes/plans.ts';

// The pretend server's 「设计」 template and the sessions made from it
// (kb/plans/2026-11-10-new-session-design-template.md), kept as the real server has them
// (apps/server/test/session-templates.test.ts, session-create.test.ts): the stories rely on it.

function setup(overrides: Parameters<typeof issue>[0] = {}) {
  const held = issue({ id: 'iss_1', ...overrides, run: { session: session({ issueId: 'iss_1', busy: false, status: 'ended' }), ...overrides.run } });
  const server = new FakeServer(world({ issues: [held] }));
  return { server, held, api: server.api };
}

const REQUEST = { name: 'design', goal: '出两版', templateId: 'design', prompt: '  出两版 \n', agent: 'claude', model: 'claude-opus-5-5' } as const;

it('普通文件夹拒绝启动和新会话', async () => {
  const held = draft();
  held.projects[0]!.git = false;
  const refused = { status: 409, code: 'project_not_git' };
  await expect(new FakeServer(held).api.startIssue(ISSUE_ID)).rejects.toMatchObject(refused);
  const { server, api } = setup();
  server.world.projects[0]!.git = false;
  await expect(api.createSession('iss_1', REQUEST)).rejects.toMatchObject(refused);
});

describe('假 Server 的「设计」模板', () => {
  it('内置模板的顺序是 planning、design、rework、verification、review，设计的标题是「设计」、name 是 design', async () => {
    const { api } = setup();
    const templates = await api.listSessionTemplates();
    expect(templates.map((t) => t.id)).toEqual(['planning', 'design', 'rework', 'verification', 'review']);
    expect(templates[1]).toMatchObject({ builtin: true, title: '设计', sessionName: 'design' });
  });

  it('渲染：设计 purpose、不用 plan mode、Issue 的开关默认值和初始配置，两份草稿，text 是按初始配置挑的', async () => {
    const { api } = setup({ run: { designSkills: true, agent: 'claude', model: 'claude-opus-5-5', effort: 'high' } });
    const rendered = await api.renderSessionTemplate('iss_1', 'design');
    expect(rendered).toMatchObject({
      name: 'design',
      purpose: 'design',
      planMode: false,
      designSkills: true,
      selection: { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' },
    });
    expect(rendered.designTexts!.skills).toContain('artifact-design skill');
    expect(rendered.designTexts!.plain).toContain('self-contained .html file');
    expect(rendered.designTexts!.skills).not.toBe(rendered.designTexts!.plain);
    expect(rendered.text).toBe(rendered.designTexts!.skills);
  });

  it.each([
    ['Claude 关着开关', { run: { designSkills: false } }, 'plain'],
    ['Codex 开着开关', { run: { agent: 'codex' as const, model: 'gpt-6.1-sol', designSkills: true } }, 'plain'],
  ] as const)('渲染：%s，text 是页面规范那份', async (_name, overrides, picked) => {
    const { api } = setup(overrides);
    const rendered = await api.renderSessionTemplate('iss_1', 'design');
    expect(rendered.text).toBe(rendered.designTexts![picked]);
    expect(rendered.designSkills).toBe(overrides.run.designSkills);
  });

  it('自建模板不能叫「设计」，内置的改不了删不了', async () => {
    const { api } = setup();
    await expect(api.createSessionTemplate({ title: '设计', sessionName: 'd', content: 'c' })).rejects.toMatchObject({ code: 'template_title_taken' });
    await expect(api.deleteSessionTemplate('design')).rejects.toMatchObject({ code: 'template_builtin' });
  });
});

describe('假 Server 新建「设计」会话', () => {
  it('带设计 skill 的 Claude：设计会话、手动来源，快照 Artifact 从关提到只要设计 skill，Issue 的设置不变', async () => {
    const { api, held } = setup();
    const result = await api.createSession('iss_1', { ...REQUEST, purpose: 'design', designSkills: true });
    expect(result.startError).toBeNull();
    expect(result.issue.run.session).toMatchObject({ name: 'design', source: 'manual', purpose: 'design', planMode: false });
    expect(result.issue.run.session!.claudeRuntime!.artifact).toBe('design_skills');
    expect(held.run.claudeRuntimeOverride ?? null).toBeNull();
  });

  it('Issue 已经全开：保持全开', async () => {
    const { api } = setup({ run: { claudeRuntimeOverride: { artifact: 'on' } } });
    const result = await api.createSession('iss_1', { ...REQUEST, purpose: 'design', designSkills: true });
    expect(result.issue.run.session!.claudeRuntime!.artifact).toBe('on');
  });

  it.each([
    ['designSkills 为 false', { designSkills: false }, 'claude', 'off'],
    ['Codex 照收', { designSkills: true }, 'codex', null],
    ['没带 designSkills，Issue 开着', {}, 'claude', 'design_skills'],
  ] as const)('%s：快照不提档或按 Issue', async (_name, extra, agent, artifact) => {
    const { api } = setup({ run: { designSkills: true } });
    const result = await api.createSession('iss_1', {
      ...REQUEST,
      agent,
      model: agent === 'codex' ? 'gpt-6.1-sol' : REQUEST.model,
      purpose: 'design',
      ...extra,
    });
    expect(result.issue.run.session!.claudeRuntime?.artifact ?? null).toBe(artifact);
  });

  it('没带 designSkills，Issue 关着：不提档', async () => {
    const { api } = setup({ run: { designSkills: false } });
    const result = await api.createSession('iss_1', { ...REQUEST, purpose: 'design' });
    expect(result.issue.run.session!.claudeRuntime!.artifact).toBe('off');
  });

  it('之后用空白新建的会话回到按 Issue 合成，不带设计 skill', async () => {
    const { api } = setup();
    await api.createSession('iss_1', { ...REQUEST, purpose: 'design', designSkills: true });
    const blank = await api.createSession('iss_1', { ...REQUEST, templateId: 'blank', name: 'blank', interrupt: true });
    expect(blank.issue.run.session).toMatchObject({ name: 'blank', purpose: null });
    expect(blank.issue.run.session!.claudeRuntime!.artifact).toBe('off');
  });

  it('请求不合要求：designSkills 只配 design 否则 400；design 配 plan mode 是 422；design 配 kind 是 400', async () => {
    const { api } = setup();
    const refused = async (input: Parameters<typeof api.createSession>[1]) =>
      api.createSession('iss_1', input).then(
        () => null,
        (error: { status: number; code: string }) => [error.status, error.code],
      );
    expect(await refused({ ...REQUEST, designSkills: true })).toEqual([400, 'invalid_request']);
    expect(await refused({ ...REQUEST, name: 'planning', purpose: 'planning', planMode: true, designSkills: false })).toEqual([400, 'invalid_request']);
    expect(await refused({ ...REQUEST, purpose: 'design', kind: 'review' })).toEqual([400, 'invalid_request']);
    expect(await refused({ ...REQUEST, purpose: 'design', planMode: true })).toEqual([422, 'invalid_request']);
  });
});

describe('假 Server 新建会话照 Server 的规则（API 74）：Goal、模板身份、自动 Name、不存 title、会话说明里的材料树', () => {
  const BLANK = { goal: '只验证导出 CSV 的列顺序', templateId: 'blank', prompt: 'Goal: 只验证导出 CSV 的列顺序', agent: 'claude', model: 'claude-opus-5-5', interrupt: true } as const;
  const refused = async (api: FakeServer['api'], input: CreateSessionInput) =>
    api.createSession('iss_1', input).then(
      () => null,
      (error: { status: number; code: string }) => [error.status, error.code],
    );

  it('Goal 缺失、只有空白、超过 2000 个字符（按看到的字符数）：422 invalid_session_goal，先于 name；正好 2000 个可以', async () => {
    const { api, server } = setup();
    const { goal: _none, ...missing } = BLANK;
    expect(await refused(api, missing as CreateSessionInput)).toEqual([422, 'invalid_session_goal']);
    expect(await refused(api, { ...BLANK, goal: ' \n\t' })).toEqual([422, 'invalid_session_goal']);
    expect(await refused(api, { ...BLANK, goal: '😀'.repeat(2001) })).toEqual([422, 'invalid_session_goal']);
    expect(await refused(api, { ...BLANK, goal: ' ', name: 'a\nb' })).toEqual([422, 'invalid_session_goal']);
    expect(server.world.issues[0]!.run.sessions).toHaveLength(1);
    expect(await refused(api, { ...BLANK, goal: '😀'.repeat(2000) })).toBeNull();
  });

  it('Name 和模板身份都不对：照 Server 的错误码顺序（Goal、Name、plan mode），是 422 invalid_session_name', async () => {
    const { api } = setup();
    expect(await refused(api, { ...BLANK, name: ' ', templateId: 'stp_x' })).toEqual([422, 'invalid_session_name']);
    expect(await refused(api, { ...BLANK, name: 'a\nb', kind: 'manual' as never })).toEqual([422, 'invalid_session_name']);
    expect(await refused(api, { ...BLANK, goal: ' ', name: ' ', templateId: 'stp_x' })).toEqual([422, 'invalid_session_goal']);
  });

  // What the real createSessionBody reports for these, and the code its route picks (tmp probe of R3-19):
  // a field with the wrong content (blank, wrong format) still lets the request's own checks run, so
  // plan mode is reported with it; a field of the wrong type or an unknown value stops them.
  it('字段不对又配了 plan mode：照真实 schema 报出的错误选码，内容不对不挡 plan mode 的检查，类型不对才挡（R3-19）', async () => {
    const { api } = setup();
    const design = { ...BLANK, templateId: 'design', purpose: 'design', planMode: true } as const;
    expect(await refused(api, { ...design, prompt: ' ' })).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, templateId: 'stp_x' })).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, kind: 'manual' as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, name: ' ' })).toEqual([422, 'invalid_session_name']);
    expect(await refused(api, { ...BLANK, goal: '', name: null as never })).toEqual([422, 'invalid_session_goal']);
    expect(await refused(api, { ...BLANK, name: null as never })).toEqual([422, 'invalid_session_name']);
  });

  // The fields the form always fills in right (agent, model, effort, the switches) stop the request's
  // own checks too when they are of the wrong type, as the real schema does (tmp probe of R3-25): plan
  // mode is then not reported and the code is 400. One of the right type with the wrong content does not.
  it('agent、model、effort 或开关的类型不对：挡住整体检查，不报 plan mode，是 400；类型对、内容不对的照样是 422（R3-25）', async () => {
    const { api } = setup();
    const design = { ...BLANK, templateId: 'design', purpose: 'design', planMode: true, prompt: ' ' } as const;
    expect(await refused(api, design)).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, model: null as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, model: '' })).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, agent: 'x' as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, effort: 3 as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, effort: '' })).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, effort: null })).toEqual([422, 'invalid_request']);
    expect(await refused(api, { ...design, designSkills: 'yes' as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, interrupt: 'yes' as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, planMode: 'yes' as never })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...design, goal: ' ', model: null as never })).toEqual([422, 'invalid_session_goal']);
    expect(await refused(api, { ...design, name: ' ', model: null as never })).toEqual([422, 'invalid_session_name']);
    expect(await refused(api, { ...BLANK, model: '' })).toEqual([400, 'invalid_request']);
  });

  it('模板身份缺失、不是 Server 收的形状、和 kind、purpose 对不上：400 invalid_request', async () => {
    const { api } = setup();
    const { templateId: _none, ...missing } = BLANK;
    expect(await refused(api, missing as CreateSessionInput)).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...BLANK, templateId: 'stp_x' })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...BLANK, templateId: 'blank', kind: 'verification' })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...BLANK, templateId: 'review' })).toEqual([400, 'invalid_request']);
    expect(await refused(api, { ...BLANK, templateId: 'design' })).toEqual([400, 'invalid_request']);
  });

  /** An issue whose first session's id is not one the fake gives the new ones (its world has no items to count from). */
  const started = () => setup({ run: { session: session({ id: 'ses_initial', issueId: 'iss_1', busy: false, status: 'ended' }) } });

  it('Name 不填：按模板类型在这个 Issue 里编号，手填名字的同类也算，撞上已有的名字就顺延；手填的原样用', async () => {
    const { api } = started();
    const named = async (input: Partial<CreateSessionInput>) => (await api.createSession('iss_1', { ...BLANK, ...input })).issue.run.session!.name;
    const design = { templateId: 'design', purpose: 'design' } as const;
    expect(await named(design)).toBe('design');
    expect(await named({ ...design, name: '手机筛选' })).toBe('手机筛选');
    expect(await named(design)).toBe('design-2');
    expect(await named({})).toBe('manual');
    expect(await named({ name: 'rework' })).toBe('rework');
    expect(await named({ templateId: 'rework' })).toBe('rework-1');
    expect(await named({ templateId: 'verification', kind: 'verification' })).toBe('verification');
    expect(await named({ name: 'manual' })).toBe('manual');
  });

  it('返工模板的草稿写着第几次返工：数的是用返工模板开的会话，自己起名的也算，叫 rework 的空白会话不算（同 Server）', async () => {
    const { api } = started();
    const draft = async () => (await api.renderSessionTemplate('iss_1', 'rework')).text;
    expect(await draft()).toContain('This is rework #1 of the issue.');
    await api.createSession('iss_1', { ...BLANK, templateId: 'rework' });
    expect(await draft()).toContain('This is rework #2 of the issue.');
    await api.createSession('iss_1', { ...BLANK, name: 'rework' });
    expect(await draft()).toContain('This is rework #2 of the issue.');
    await api.createSession('iss_1', { ...BLANK, templateId: 'rework', name: '修登录' });
    expect(await draft()).toContain('This is rework #3 of the issue.');
  });

  it('标准 fixture（初始会话就叫 ses_1、还没有时间线）：连开两条空白会话，id 各不相同，上一条指得对，名字是 manual、manual-1', async () => {
    const { api, server } = setup();
    const first = (await api.createSession('iss_1', BLANK)).issue.run.session!;
    const second = (await api.createSession('iss_1', BLANK)).issue.run.session!;
    const ids = server.world.issues[0]!.run.sessions!.map((held) => held.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe('ses_1');
    expect([first.name, second.name]).toEqual(['manual', 'manual-1']);
    expect(first.previousSessionId).toBe('ses_1');
    expect(second.previousSessionId).toBe(first.id);
    expect(server.world.sessionTemplateIds).toEqual({ [first.id]: 'blank', [second.id]: 'blank' });
  });

  it('自建模板用它的默认 name 做基名；模板删了（或没有过）照样能开，基名退回 manual，照旧按这个模板编号', async () => {
    const { api } = started();
    const mine = await api.createSessionTemplate({ title: '只修文案', sessionName: 'copy', content: 'Fix the copy.' });
    expect(mine.id).toMatch(/^stp_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect((await api.createSession('iss_1', { ...BLANK, templateId: mine.id })).issue.run.session!.name).toBe('copy');
    await api.deleteSessionTemplate(mine.id);
    expect((await api.createSession('iss_1', { ...BLANK, templateId: mine.id })).issue.run.session!.name).toBe('manual-1');
    expect((await api.createSession('iss_1', { ...BLANK, templateId: `stp_${'Z'.repeat(26)}` })).issue.run.session!.name).toBe('manual');
  });

  it('不存 title（收下不用）；会话带上 Goal；第一条消息、时间线首条和 Agent 收到的逐字一样', async () => {
    const { api, server } = setup();
    const goal = ' 第一行\n{{issueTitle}} {{…}}\n ';
    const prompt = `Fix.\n\nGoal: ${goal}`;
    const made = (await api.createSession('iss_1', { ...BLANK, title: '修计数', goal, prompt })).issue.run.session!;
    expect(made).toMatchObject({ title: null, goal });
    expect(server.world.items[made.id]![0]).toMatchObject({ kind: 'user_message', text: prompt });
    expect(server.received.at(-1)).toBe(prompt);
  });

  it('排队时队列预告的就是自动 Name', async () => {
    const scene = world({ issues: [issue({ id: 'iss_1', run: { session: session({ issueId: 'iss_1', busy: false, status: 'ended' }) } })] });
    scene.issues.push(
      issue({
        id: 'iss_hold',
        number: 24,
        run: {
          mainHold: { since: ago(600), queuedBehind: 0, deviceId: DEVICE_ID, cwd: REPO },
          session: session({ id: 'ses_hold', issueId: 'iss_hold' }),
        },
      }),
    );
    const server = new FakeServer(scene);
    const { issue: queued } = await server.api.createSession('iss_1', { ...BLANK, templateId: 'rework', writesCode: true, queue: true });
    expect(queued.run.queue).toMatchObject({ kind: 'session', sessionName: 'rework' });
  });

  it('会话说明里有新建当时这个 Issue 的材料树：plan 的各版、各批产物', async () => {
    const server = new FakeServer(planNamingArtifacts());
    const held = server.world.issues.find((item) => item.id === ISSUE_ID)!;
    const made = (await server.api.createSession(ISSUE_ID, { ...BLANK, interrupt: true })).issue.run.session!;
    const note = made.sessionNote!;
    expect(note).toContain(`Issue #${held.number}\n`);
    expect(note).toContain('Plan (1 version)');
    expect(note).toContain('Artifacts (2 submissions)');
    expect(note).toContain('#1 模型选择的两版设计稿/ (2 files)');
    expect(note).toContain('#2 卡片改大/ (1 file)');
  });
});

describe('假 Server 自动接力开的验证、Code Review 会话和手动新建的共用按类型编号（Server 的 session-names）', () => {
  afterEach(() => vi.useRealTimers());

  const BLANK = { goal: '修计数', templateId: 'blank', prompt: 'Goal: 修计数', agent: 'claude', model: 'claude-opus-5-5', interrupt: true } as const;

  it.each([
    ['验证', { verificationMode: 'auto' as const }, 'verification' as const],
    ['Code Review', { autoReview: true }, 'review' as const],
  ])('%s：历史里有一条同类会话，手动开普通会话、它接力出来的叫 xxx-1；手填别名的同类会话也计数，再接力叫 xxx-3', async (_name, settings, kind) => {
    vi.useFakeTimers();
    const history = session({ id: 'ses_old', issueId: 'iss_1', name: kind, source: kind, status: 'ended', busy: false });
    const held = issue({ id: 'iss_1', run: { ...settings, session: history, sessions: [history] } });
    const server = new FakeServer(world({ issues: [held] }));
    const create = async (input: Partial<CreateSessionInput> = {}) => {
      const made = server.api.createSession('iss_1', { ...BLANK, ...input });
      await vi.advanceTimersByTimeAsync(200);
      return (await made).issue.run.session!;
    };
    /** The main session asks for its follow-up and its turn ends (handoff → requestAfterTurn → startFollowUp). */
    const followUp = async (sessionId: string) => {
      server.handoff(sessionId);
      await vi.advanceTimersByTimeAsync(3000);
      return server.world.issues[0]!.run.session!;
    };
    const manual = await create();
    expect(manual.name).toBe('manual');
    const auto = await followUp(manual.id);
    expect(auto).toMatchObject({ source: kind, name: `${kind}-1`, previousSessionId: manual.id });
    expect(auto.id).not.toBe(manual.id);
    const named = await create({ templateId: kind, kind, name: '手填的检查' });
    expect(named.name).toBe('手填的检查');
    const again = await create();
    expect(again.name).toBe('manual-1');
    expect((await followUp(again.id)).name).toBe(`${kind}-3`);
    const names = server.world.issues[0]!.run.sessions!.map((held) => held.name);
    expect(names).toEqual([kind, 'manual', `${kind}-1`, '手填的检查', 'manual-1', `${kind}-3`]);
  });
});
