import { describe, expect, it } from 'vitest';
import type { FollowUpAgentSettings } from '../src/lib/api/types.ts';
import {
  BLANK_TEMPLATE,
  defaultSessionSelection,
  DESIGN_GOAL,
  designDraft,
  designDrafts,
  draftEdited,
  draftGoal,
  formDraft,
  formWritten,
  goalDraft,
  keptNewSession,
  type NewSessionForm,
  newSessionHandover,
  newSessionRequest,
  PLANNING_PLACEHOLDER,
  planModeFixed,
  planningDraft,
  promptEdited,
  refilledForm,
  REWORK_GOAL,
  sentDraft,
  splitGoal,
  switchedDesignDraft,
  switchedPlanningDraft,
  type TemplateBase,
  templateDraft,
  templateGoal,
  templatePlanMode,
  templateSwitchNote,
  unlistedTemplate,
  withPrompt,
  writesCodeSwitch,
} from '../src/lib/new-session.ts';
import { type PromptDraft, type PromptTag, EMPTY_DRAFT, draftFromSegments } from '../src/lib/prompt-draft.ts';
import { issue } from '../src/storybook/fixtures.ts';

/** A draft without variables: plain text. */
const plain = (text: string): PromptDraft => ({ text, tags: [] });
/** What a template renders: the text and its pieces. */
const rendering = (text: string) => ({ text, segments: text ? [{ text }] : [], variables: [] });
/** `text` typed at the start of the draft: its tags move along. */
const typedBefore = (draft: PromptDraft, text: string): PromptDraft => ({
  text: text + draft.text,
  tags: draft.tags.map((tag) => ({ ...tag, from: tag.from + text.length, to: tag.to + text.length })),
});
/** The Goal's tag deleted whole, its text with it. */
const goalRemoved = (draft: PromptDraft): PromptDraft => {
  const goal = draft.tags.find((tag) => tag.bound)!;
  return { text: draft.text.slice(0, goal.from) + draft.text.slice(goal.to), tags: draft.tags.filter((tag) => tag !== goal) };
};
/** The Goal's tag expanded. */
const goalExpanded = (draft: PromptDraft): PromptDraft => ({
  ...draft,
  tags: draft.tags.map((tag) => (tag.bound ? { ...tag, expanded: true } : tag)),
});

// The new-session form (M1「新建会话」): the agent it starts with, whether the user changed what a
// template filled in (switching templates then asks first), and the request it sends. What the user
// wrote goes out exactly as written; the server renders the templates, the web never does.

describe('默认的 Agent 配置 defaultSessionSelection（执行 plan 的弹层也用它）', () => {
  const NONE: FollowUpAgentSettings = { execute: null, review: null, verification: null, merge: null };

  it('是 Issue 的执行一行，不是初始会话的配置，也不看上次用过的 preset', () => {
    const own = issue({
      run: {
        agent: 'claude',
        model: 'claude-sonnet-5-5',
        executeAgent: 'codex',
        executeModel: 'gpt-6-astra',
        executeEffort: 'high',
      },
    });
    expect(defaultSessionSelection(own, NONE)).toEqual({ agent: 'codex', model: 'gpt-6-astra', effort: 'high' });
  });

  it('执行一行没写 effort：照样不写，用模型的默认', () => {
    expect(
      defaultSessionSelection(issue({ run: { executeAgent: 'claude', executeModel: 'claude-sonnet-5-5', executeEffort: null } }), NONE),
    ).toEqual({ agent: 'claude', model: 'claude-sonnet-5-5', effort: null });
  });

  it('执行一行跟随：提示词页给执行选的，没选是内置默认；提示词页还没读到时不知道（选择组件显示读取中）', () => {
    const follows = issue({ run: { agent: 'codex', model: 'gpt-6', executeAgent: null, executeModel: null, executeEffort: null } });
    const sonnet = { agent: 'claude' as const, model: 'claude-sonnet-5-5', effort: 'low' };
    expect(defaultSessionSelection(follows, { ...NONE, execute: sonnet })).toEqual(sonnet);
    expect(defaultSessionSelection(follows, NONE)).toEqual({ agent: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' });
    expect(defaultSessionSelection(follows, undefined)).toBeNull();
  });
});

describe('模板填进表单的内容 templateDraft', () => {
  it('返工和自建模板：Name 空着（Server 起名），第一条消息是渲染好的正文接 Goal 段，记下模板身份', () => {
    expect(templateDraft({ name: 'rework', ...rendering('Fix it.\n') }, 'rework', '')).toEqual({
      name: '',
      templateId: 'rework',
      goal: '',
      ...withPrompt(goalDraft(plain('Fix it.\n'), '')),
    });
    expect(templateDraft({ name: 'mine', ...rendering('Mine.') }, 'stp_01J', '只改文案')).toMatchObject({
      templateId: 'stp_01J',
      goal: '只改文案',
      prompt: 'Mine.\n\nGoal: 只改文案',
    });
  });

  it('变量代入的值成为标签：第一条消息是全文，标签盖住各处的值，最后是 Goal 标签', () => {
    const segments = [{ text: 'Fix ' }, { variable: 'issueTitle', value: '登录' }, { text: '.' }];
    const filled = templateDraft({ name: 'rework', text: 'Fix 登录.', segments, variables: [] }, 'rework', '改计数');
    expect(filled.prompt).toBe('Fix 登录.\n\nGoal: 改计数');
    expect(filled.tags).toEqual([
      { from: 4, to: 6, name: 'issueTitle', value: '登录', expanded: false },
      { from: 15, to: 18, name: 'goal', value: '改计数', expanded: false, bound: true },
    ]);
  });

  it('空白：只有 Goal: 和 Goal 标签', () => {
    expect(templateDraft({ name: '', ...rendering('') }, BLANK_TEMPLATE, '')).toEqual({
      name: '',
      templateId: 'blank',
      goal: '',
      ...withPrompt(goalDraft(EMPTY_DRAFT, '')),
    });
    expect(BLANK_TEMPLATE).toBe('blank');
  });

  it('验证、Code Review：带上 kind，不再填 title（Server 不用它）', () => {
    const filled = templateDraft({ name: 'review', ...rendering('Review.'), kind: 'review', title: 'Code Review' }, 'review', '');
    expect(filled).toEqual({ name: '', templateId: 'review', goal: '', ...withPrompt(goalDraft(plain('Review.'), '')), kind: 'review' });
    expect(filled).not.toHaveProperty('title');
  });

  it('规划：带 purpose；plan mode 开着时正文留空，只有 Goal: 和标签，由 Goal 说要规划什么', () => {
    const rendered = { name: 'planning', ...rendering('Plan {{…}} rendered'), purpose: 'planning' as const, planMode: true };
    expect(templateDraft(rendered, 'planning', '按 #1 的结论写 plan')).toEqual({
      name: '',
      templateId: 'planning',
      goal: '按 #1 的结论写 plan',
      ...withPrompt(goalDraft(EMPTY_DRAFT, '按 #1 的结论写 plan')),
      purpose: 'planning',
    });
    expect(PLANNING_PLACEHOLDER).toBe('写要规划什么，比如：按 #1 会话的讨论结论写 plan');
  });

  it('规划，Server 说 plan mode 关着：正文是按这个 Issue 渲染好的「规划」提示词，接 Goal 段', () => {
    const rendered = { name: 'planning', ...rendering('This is a planning session.\n'), purpose: 'planning' as const, planMode: false };
    expect(templateDraft(rendered, 'planning', '')).toMatchObject({
      prompt: 'This is a planning session.\n\n\nGoal: ',
      purpose: 'planning',
    });
  });
});

describe('默认的 Goal templateGoal、换模板时的 Goal refilledForm', () => {
  it('选设计填「请根据 Issue 的描述来进行设计」；从待你处理的返工进来填「按本次验证结果返工」', () => {
    expect(DESIGN_GOAL).toBe('请根据 Issue 的描述来进行设计');
    expect(REWORK_GOAL).toBe('按本次验证结果返工');
    expect(templateGoal('design')).toBe(DESIGN_GOAL);
    expect(templateGoal('rework', true)).toBe(REWORK_GOAL);
  });

  it('其他入口从空开始，包括在模板选择器里选「返工」', () => {
    for (const templateId of ['blank', 'planning', 'rework', 'verification', 'review', 'stp_01J'])
      expect(templateGoal(templateId)).toBe('');
    expect(templateGoal('blank', true)).toBe('');
  });

  const designRender = { name: 'design', ...rendering('Design.'), purpose: 'design' as const };
  const planningRender = { name: 'planning', ...rendering('Plan.'), purpose: 'planning' as const };

  it('换模板：没写过的 Goal（模板预填的、空着的）换成新模板的预填；新表单记下 Goal 不是你写的', () => {
    const designed = refilledForm(designRender, 'design', { goal: '' }, DESIGN_GOAL);
    expect(designed).toEqual(templateDraft(designRender, 'design', DESIGN_GOAL));
    expect(designed.goalWritten).toBeUndefined();
    const planned = refilledForm(planningRender, 'planning', designed, '');
    expect(planned.goal).toBe('');
    expect(refilledForm(designRender, 'design', planned, DESIGN_GOAL).goal).toBe(DESIGN_GOAL);
  });

  it('换模板：你写过的 Goal 留着，清空了也算写过，恰好和下一个模板的预填一样也算；新表单仍记着是你写的', () => {
    for (const goal of ['只设计手机筛选器', '', DESIGN_GOAL]) {
      const kept = refilledForm(planningRender, 'planning', { goal, goalWritten: true }, '');
      expect(kept).toEqual({ ...templateDraft(planningRender, 'planning', goal), goalWritten: true });
      expect(refilledForm(designRender, 'design', kept, DESIGN_GOAL)).toMatchObject({ goal, goalWritten: true });
    }
  });
});

describe('Goal 输入框和第一条消息里的 Goal 标签 sentDraft、promptEdited', () => {
  const BODY = draftFromSegments([{ text: 'Fix ' }, { variable: 'issueTitle', value: '登录' }, { text: '.' }]);
  const form = (goal: string, draft: PromptDraft): NewSessionForm => ({ name: '', goal, ...withPrompt(draft) });

  it('标签写的就是 Goal（编辑器已经同步）：发出的就是这份草稿本身', () => {
    const draft = goalDraft(BODY, '改计数');
    expect(sentDraft(form('改计数', draft))).toEqual(draft);
  });

  it('编辑器还没接手时改了 Goal（加载中、快捷返工的简版）：发出时标签那段换成 Goal，后面的标签跟着挪', () => {
    const typed = { ...goalDraft(BODY, '改计数'), text: 'Fix 登录.\n\nGoal: 改计数\n另外看一眼文案' };
    const after = { from: typed.text.length - 4, to: typed.text.length, name: 'issueTitle', value: '看一眼文案', expanded: true };
    const sent = sentDraft(form('只改登录失败的计数', { ...typed, tags: [...typed.tags, after] }));
    expect(sent.text).toBe('Fix 登录.\n\nGoal: 只改登录失败的计数\n另外看一眼文案');
    expect(sent.tags.at(-2)).toMatchObject({ name: 'goal', bound: true, value: '只改登录失败的计数', expanded: false });
    expect(sent.text.slice(sent.tags.at(-1)!.from, sent.tags.at(-1)!.to)).toBe('一眼文案');
    expect(sent.tags[0]).toEqual(BODY.tags[0]);
  });

  it('删掉了整个 Goal 标签：Goal 改了也不补回，发出的是删后的全文', () => {
    const removed = goalRemoved(goalDraft(BODY, '改计数'));
    expect(sentDraft(form('只改登录失败的计数', removed))).toEqual(removed);
  });

  it('多行、首尾空白、看着像变量的 Goal：原样放进标签那段', () => {
    const goal = ' 第一行\n{{issueTitle}} {{…}}\n ';
    expect(sentDraft(form(goal, goalDraft(BODY, ''))).text).toBe(`Fix 登录.\n\nGoal: ${goal}`);
  });

  it('promptEdited：编辑器交回的草稿，标签在就连 Goal 一起改；标签删了只改第一条消息，Goal 不动', () => {
    const draft = goalDraft(BODY, '改成平板');
    expect(promptEdited(draft, '改成手机')).toEqual({ ...withPrompt(draft), goal: '改成平板', goalWritten: true });
    expect(promptEdited(goalExpanded({ ...draft, text: 'Fix 登录.\n\nGoal: ' }), '改成平板')).toMatchObject({ goal: '', goalWritten: true });
    const removed = goalRemoved(draft);
    expect(promptEdited(removed, '改成平板')).toEqual(withPrompt(removed));
  });

  it('promptEdited：标签写的和 Goal 框一样（编辑器跟着 Goal 框、模板填进来），不算你在标签里写了 Goal', () => {
    const draft = goalDraft(BODY, DESIGN_GOAL);
    expect(promptEdited(draft, DESIGN_GOAL)).toEqual({ ...withPrompt(draft), goal: DESIGN_GOAL });
  });
});

describe('第一条消息末尾的 Goal 段 goalDraft、splitGoal、draftGoal', () => {
  const BODY = draftFromSegments([{ text: 'Design.\n' }, { variable: 'issueDescription', value: '登录页' }]);
  const goalTag = (from: number, value: string): PromptTag => ({
    from,
    to: from + value.length,
    name: 'goal',
    value,
    expanded: false,
    bound: true,
  });
  /** `head`, then the Goal's tag holding `goal`: a draft as the user may have left it. */
  const paragraph = (head: string, goal = '只看登录页'): PromptDraft => ({
    text: head + goal,
    tags: [...BODY.tags, goalTag(head.length, goal)],
  });

  it('非空模板：正文、空一行、Goal: 和 Goal 标签（收起、bound）；空模板只有 Goal: 和标签', () => {
    const head = 'Design.\n登录页\n\nGoal: ';
    expect(goalDraft(BODY, '只设计手机筛选器')).toEqual({
      text: `${head}只设计手机筛选器`,
      tags: [...BODY.tags, goalTag(head.length, '只设计手机筛选器')],
    });
    expect(goalDraft(EMPTY_DRAFT, '只验证导出 CSV 的列顺序')).toEqual({
      text: 'Goal: 只验证导出 CSV 的列顺序',
      tags: [goalTag(6, '只验证导出 CSV 的列顺序')],
    });
    expect(goalDraft(EMPTY_DRAFT, '')).toEqual({ text: 'Goal: ', tags: [goalTag(6, '')] });
  });

  it('拆得开：拆出的正文和 Goal 标签就是拼进去的；正文里自己写的 Goal: 是普通文字', () => {
    for (const body of [BODY, EMPTY_DRAFT, plain('Goal: 先写测试\n只看登录页'), plain('以换行结尾\n'), plain('\n')]) {
      const draft = goalDraft(body, '只看登录页');
      expect(splitGoal(draft)).toEqual({ body, goal: draft.tags.at(-1) });
    }
    expect(splitGoal(goalExpanded(goalDraft(BODY, 'x')))?.goal.expanded).toBe(true);
  });

  it('Goal 段被改过就拆不开：删了标签、标签后面又写了字、改了 Goal: 或空行', () => {
    expect(splitGoal(paragraph('Design.\n登录页\n\nGoal: '))?.body).toEqual(BODY);
    const after = paragraph('Design.\n登录页\n\nGoal: ');
    for (const changed of [
      goalRemoved(after),
      { ...after, text: `${after.text}，顺便改文案` },
      paragraph('Design.\n登录页\n\nGoal:'),
      paragraph('Design.\n登录页\n\ngoal: '),
      paragraph('Design.\n登录页\nGoal: '),
      paragraph('Design.\n登录页Goal: '),
      { text: '\n\nGoal: 只看登录页', tags: [goalTag(8, '只看登录页')] },
      { ...after, tags: after.tags.map((tag) => ({ ...tag, bound: undefined })) },
    ])
      expect(splitGoal(changed)).toBeUndefined();
  });

  it('多行、首尾空白、看着像变量的 Goal：原样拼进去，拆出来还是它', () => {
    const goal = ' 第一行\n{{issueTitle}} {{…}}\n ';
    const draft = goalDraft(BODY, goal);
    expect(draft.text.endsWith(`\n\nGoal: ${goal}`)).toBe(true);
    expect(draftGoal(draft)).toBe(goal);
    expect(splitGoal(draft)?.body).toEqual(BODY);
  });

  it('draftGoal：标签在就是它现在的文字（后面写了字也是），删掉了就没有', () => {
    const draft = goalDraft(BODY, '只看登录页');
    expect(draftGoal(draft)).toBe('只看登录页');
    expect(draftGoal({ ...draft, text: `${draft.text}。` })).toBe('只看登录页');
    expect(draftGoal(goalRemoved(draft))).toBeUndefined();
    expect(draftGoal(BODY)).toBeUndefined();
  });
});

describe('plan mode 开关能不能动 planModeFixed', () => {
  it('验证、Code Review 固定关；规划模板能关了（spec B），和空白、其他模板一样由你选', () => {
    expect(planModeFixed({ kind: 'verification' })).toBe(false);
    expect(planModeFixed({ purpose: 'planning' })).toBeUndefined();
    expect(planModeFixed({})).toBeUndefined();
  });
});

describe('选了模板之后的 plan mode templatePlanMode', () => {
  const planning = { name: 'planning', ...rendering('Plan.'), purpose: 'planning' as const, planMode: true };

  it('验证、Code Review：关', () => {
    expect(templatePlanMode({ name: 'review', ...rendering('Review.'), kind: 'review' }, {}, true)).toBe(false);
  });

  it('规划：照 Server 给的，开着；没说时也开着', () => {
    expect(templatePlanMode(planning, {}, false)).toBe(true);
    expect(templatePlanMode({ ...planning, planMode: false }, {}, true)).toBe(false);
    const { planMode: _unsaid, ...unsaid } = planning;
    expect(templatePlanMode(unsaid, {}, false)).toBe(true);
  });

  it('从规划换成空白、返工或自建模板：回到关着，新建会话本来就不开；别的换法不动你选的', () => {
    expect(templatePlanMode({ name: '', ...rendering('') }, { purpose: 'planning' }, true)).toBe(false);
    expect(templatePlanMode({ name: 'rework', ...rendering('Fix.') }, { purpose: 'planning' }, true)).toBe(false);
    expect(templatePlanMode({ name: 'rework', ...rendering('Fix.') }, {}, true)).toBe(true);
    expect(templatePlanMode({ name: '', ...rendering('') }, { kind: 'review' }, false)).toBe(false);
  });
});

describe('规划模板的草稿跟着 plan mode 换（spec B「在哪关 plan mode」）', () => {
  const TEXT = 'This is a planning session.\n\n登录页\n';
  const RENDERED = draftFromSegments([{ text: 'This is a planning session.\n\n' }, { variable: 'issueDescription', value: '登录页' }, { text: '\n' }]);
  const text = (draft: PromptDraft) => draft.text;

  it('开着是空的，由你写要规划什么；关了是渲染好的「规划」提示词，带着标签', () => {
    expect(planningDraft(RENDERED, true)).toEqual({ text: '', tags: [] });
    expect(planningDraft(RENDERED, false)).toBe(RENDERED);
    expect(RENDERED.text).toBe(TEXT);
  });

  it('草稿没动过：关上换成规划提示词（连标签），再打开变回只有 Goal 段，来回都跟着', () => {
    const empty = goalDraft(EMPTY_DRAFT, '');
    const off = switchedPlanningDraft(empty, RENDERED, false);
    expect(off).toEqual(goalDraft(RENDERED, ''));
    const on = switchedPlanningDraft(off, RENDERED, true);
    expect(on).toEqual(empty);
    expect(switchedPlanningDraft(on, RENDERED, false)).toEqual(off);
  });

  it('只展开过标签不算改过：照样跟着开关换', () => {
    const expanded = goalDraft({ ...RENDERED, tags: RENDERED.tags.map((tag) => ({ ...tag, expanded: true })) }, '');
    expect(text(switchedPlanningDraft(expanded, RENDERED, true))).toBe('Goal: ');
  });

  it('整段删掉了（全文删光，或删了 Goal 段、只留模板正文）：开关怎么切都不再跟，留着你删后的样子', () => {
    const cleared = plain('');
    expect(switchedPlanningDraft(cleared, RENDERED, false)).toBe(cleared);
    const bodyOnly = { ...RENDERED };
    expect(switchedPlanningDraft(bodyOnly, RENDERED, true)).toBe(bodyOnly);
  });

  it('填了 Goal 也照样跟着换：只换模板正文，Goal 段原样接回（值、展开都在）', () => {
    const on = goalExpanded(goalDraft(EMPTY_DRAFT, '只规划导出'));
    const off = switchedPlanningDraft(on, RENDERED, false);
    expect(off).toEqual(goalExpanded(goalDraft(RENDERED, '只规划导出')));
    expect(switchedPlanningDraft(off, RENDERED, true)).toEqual(on);
  });

  it('改过模板正文或删了 Goal 标签：开关怎么切都不动它', () => {
    const off = goalDraft(RENDERED, '只规划导出');
    for (const edited of [typedBefore(off, '只看登录页。'), goalRemoved(off)])
      expect(switchedPlanningDraft(edited, RENDERED, true)).toBe(edited);
    const on = goalDraft(EMPTY_DRAFT, '只规划导出');
    expect(switchedPlanningDraft(typedBefore(on, '按 #1 的结论\n\n'), RENDERED, false).text).toBe(`按 #1 的结论\n\n${on.text}`);
  });

  it('草稿改过（多了一个字、少了结尾的换行，或者开着时写了要规划什么）：开关怎么切都不动它', () => {
    for (const [edited, planMode] of [[`${TEXT}只看登录页`, true], [TEXT.trimEnd(), true], ['按 #1 的结论写 plan', false], [' ', false]] as const) {
      const draft = plain(edited);
      expect(switchedPlanningDraft(draft, RENDERED, planMode)).toBe(draft);
    }
  });
});

describe('改过模板填的内容没有 draftEdited（换模板之前要不要先问）', () => {
  const filled = { name: 'rework', prompt: 'The work so far…\n\nProblems:\n' };

  it('和模板填的一字不差：没改过，换模板直接换', () => {
    expect(draftEdited(filled, filled)).toBe(false);
  });

  it('带 Goal 段：只比模板正文、name 和你写过的 Goal；模板预填的 Goal、只展开标签不算改过；改了正文或删了标签算', () => {
    const body = plain('Design the login page.');
    const designed = { name: '', goal: DESIGN_GOAL, ...withPrompt(goalDraft(body, DESIGN_GOAL)) };
    expect(draftEdited(designed, designed)).toBe(false);
    expect(draftEdited({ ...designed, ...withPrompt(goalExpanded(formDraft(designed))) }, designed)).toBe(false);
    const goal = '只设计手机筛选器';
    expect(draftEdited({ ...designed, goal, goalWritten: true, ...withPrompt(goalDraft(body, goal)) }, designed)).toBe(true);
    expect(draftEdited({ ...designed, goalWritten: true }, designed)).toBe(true);
    expect(draftEdited({ ...designed, ...withPrompt(typedBefore(formDraft(designed), '先读 plan。')) }, designed)).toBe(true);
    expect(draftEdited({ ...designed, ...withPrompt(goalRemoved(formDraft(designed))) }, designed)).toBe(true);
    expect(draftEdited({ ...designed, name: 'design-x' }, designed)).toBe(true);
  });

  it('空白模板带 Goal 段：只填了 Goal 也算改过（换模板要先问），在 Goal: 前面写了字算', () => {
    const blank = { name: '', goal: '', ...withPrompt(goalDraft(EMPTY_DRAFT, '')) };
    expect(draftEdited(blank, blank)).toBe(false);
    expect(draftEdited({ ...blank, goal: '只验证导出', goalWritten: true, ...withPrompt(goalDraft(EMPTY_DRAFT, '只验证导出')) }, blank)).toBe(true);
    expect(draftEdited({ ...blank, ...withPrompt(goalDraft(plain('先读记录。'), '')) }, blank)).toBe(true);
  });

  it('换模板前的确认把 Goal 的去向说清：你写的留着；模板预填的换成新模板的，或清空', () => {
    const written = { goal: '只修计数', goalWritten: true };
    expect(templateSwitchNote('design', written)).toContain('Goal 留着你写的「只修计数」');
    expect(templateSwitchNote('blank', { goal: '', goalWritten: true })).toContain('Goal 留着你写的（空的）');
    expect(templateSwitchNote('design', { goal: '' })).toContain(`Goal 换成「${DESIGN_GOAL}」`);
    expect(templateSwitchNote('planning', { goal: DESIGN_GOAL })).toContain('上个模板填的 Goal 会清空');
    expect(templateSwitchNote('blank', { goal: '' })).not.toContain('Goal');
    expect(templateSwitchNote('blank', written)).toMatch(/^会清空 Name 和第一条消息/);
    expect(templateSwitchNote('review', written)).toMatch(/^会清空 Name、换掉第一条消息/);
  });

  it('第一条消息或 name 改了一个字：改过了', () => {
    expect(draftEdited({ ...filled, prompt: `${filled.prompt}登录失败返回 500` }, filled)).toBe(true);
    expect(draftEdited({ ...filled, name: 'rework-2' }, filled)).toBe(true);
  });

  it('从空白开始：写了什么就是改过，什么都没写就不是', () => {
    const blank = { name: '', prompt: '' };
    expect(draftEdited(blank, blank)).toBe(false);
    expect(draftEdited({ name: '', prompt: ' ' }, blank)).toBe(true);
  });
});

describe('选择框里没有的模板 unlistedTemplate（已删除的自建模板、模板还没读到）', () => {
  const list = [{ id: 'design', title: '设计' }];
  const MINE = 'stp_01JABCDEFGHJKMNPQRSTVWXYZ0';

  it('空白、列表里有的：不另加', () => {
    expect(unlistedTemplate('blank', list, undefined)).toBeUndefined();
    expect(unlistedTemplate('design', list, '设计')).toBeUndefined();
  });

  it('列表读到了却没有它：单独一项，写明已删除，带上原来的标题；不知道标题时说是自建模板', () => {
    expect(unlistedTemplate(MINE, list, '只修文案')).toEqual({ value: MINE, label: '只修文案（已删除）' });
    expect(unlistedTemplate(MINE, list, undefined)).toEqual({ value: MINE, label: '自建模板（已删除）' });
  });

  it('列表还没读到：单独一项，显示原来的标题，不说删除', () => {
    expect(unlistedTemplate(MINE, undefined, '只修文案')).toEqual({ value: MINE, label: '只修文案' });
    expect(unlistedTemplate('design', undefined, undefined)).toEqual({ value: 'design', label: 'design' });
  });
});

describe('「改代码（占用主分支）」开关 writesCodeSwitch', () => {
  const main = { run: { workspace: 'main' as const, worktree: null } };
  it('主分支 Issue：空白、返工、自建模板由你选；验证固定开；Code Review、规划、设计、plan mode 不显示', () => {
    expect(writesCodeSwitch(main, {}, false)).toBe('open');
    expect(writesCodeSwitch(main, { kind: 'verification' }, false)).toBe('fixed');
    expect(writesCodeSwitch(main, { kind: 'review' }, false)).toBe('hidden');
    expect(writesCodeSwitch(main, { purpose: 'planning' }, false)).toBe('hidden');
    expect(writesCodeSwitch(main, { purpose: 'design' }, false)).toBe('hidden');
    expect(writesCodeSwitch(main, {}, true)).toBe('hidden');
  });
  it('worktree Issue 不显示，改成 worktree 的主分支 Issue 也不显示', () => {
    expect(writesCodeSwitch({ run: { workspace: 'worktree', worktree: null } }, {}, false)).toBe('hidden');
    expect(writesCodeSwitch({ run: { workspace: 'main', worktree: {} as never } }, {}, false)).toBe('hidden');
  });
});

describe('新建会话的请求 newSessionRequest', () => {
  const selection = { agent: 'claude' as const, model: 'claude-opus-5-5', effort: 'high' };
  /** A form as a template filled it, then written in: `body`, the Goal paragraph saying `goal`. */
  const filled = (fields: Partial<NewSessionForm>, body = '', goal = 'g'): NewSessionForm => ({
    name: '',
    goal,
    templateId: 'blank',
    ...withPrompt(goalDraft(plain(body), goal)),
    ...fields,
  });

  it('改代码和主分支被占用时的回答：照给的带上，不给就不带', () => {
    expect(newSessionRequest(filled({}), selection, false, false, { writesCode: true, queue: true })).toMatchObject({ writesCode: true, queue: true });
    expect(newSessionRequest(filled({}), selection, false, false, { writesCode: false })).toMatchObject({ writesCode: false });
    expect(newSessionRequest(filled({}), selection, false, false)).not.toHaveProperty('writesCode');
  });

  it('Goal、模板身份和第一条消息的全文原样发出（首尾空白、换行都在）；Name 空着不发，由 Server 起名；不发 title', () => {
    const goal = ' 第一行\n{{issueTitle}} {{…}}\n ';
    expect(newSessionRequest(filled({ templateId: 'rework' }, '\n先读记录。\n', goal), selection, false, false)).toEqual({
      goal,
      templateId: 'rework',
      prompt: `\n先读记录。\n\n\nGoal: ${goal}`,
      agent: 'claude',
      model: 'claude-opus-5-5',
      effort: 'high',
      planMode: false,
    });
  });

  it('填了 Name：原样发出', () => {
    expect(newSessionRequest(filled({ name: ' fix ' }), selection, false, false)).toMatchObject({ name: ' fix ' });
  });

  it('发出的第一条消息就是编辑器里最后的全文；编辑器还没接手时 Goal 改过，标签那段写的是 Goal', () => {
    const form = filled({}, 'Fix.', '改计数');
    expect(newSessionRequest({ ...form, goal: '只改计数' }, selection, false, false)).toMatchObject({
      goal: '只改计数',
      prompt: 'Fix.\n\nGoal: 只改计数',
    });
    const removed = { ...form, ...withPrompt(goalRemoved(formDraft(form))), goal: '只改计数' };
    expect(newSessionRequest(removed, selection, false, false)).toMatchObject({ goal: '只改计数', prompt: 'Fix.\n\nGoal: ' });
  });

  it('规划模板：模板身份 planning，带 purpose planning，plan mode 开着', () => {
    expect(newSessionRequest(filled({ templateId: 'planning', purpose: 'planning' }, '', ' 按 #1 的结论写 plan \n'), selection, true, false)).toEqual({
      goal: ' 按 #1 的结论写 plan \n',
      templateId: 'planning',
      prompt: 'Goal:  按 #1 的结论写 plan \n',
      agent: 'claude',
      model: 'claude-opus-5-5',
      effort: 'high',
      planMode: true,
      purpose: 'planning',
    });
    expect(newSessionRequest(filled({}), selection, true, false)).not.toHaveProperty('purpose');
  });

  it('规划模板关了 plan mode：照样带 purpose planning，plan mode 写明关着，第一条消息是框里的规划提示词，原样', () => {
    expect(
      newSessionRequest(filled({ templateId: 'planning', purpose: 'planning' }, 'This is a planning session.\n'), selection, false, false),
    ).toMatchObject({ purpose: 'planning', planMode: false, prompt: 'This is a planning session.\n\n\nGoal: g' });
  });

  it('验证、Code Review：模板身份和 kind 一样，plan mode 关着', () => {
    expect(newSessionRequest(filled({ templateId: 'review', kind: 'review' }), selection, true, false)).toMatchObject({
      templateId: 'review',
      kind: 'review',
      planMode: false,
    });
  });

  it('plan mode 开着、要先打断主会话时带上', () => {
    expect(newSessionRequest(filled({}), selection, true, true)).toMatchObject({ planMode: true, interrupt: true });
    expect(newSessionRequest(filled({}), selection, false, false)).not.toHaveProperty('interrupt');
  });

  it('没记下模板身份的表单（不该有）：当作空白', () => {
    const { templateId: _none, ...form } = filled({});
    expect(newSessionRequest(form, selection, false, false).templateId).toBe('blank');
  });
});

describe('手动检查会话的种类', () => {
  it.each(['verification', 'review'] as const)('%s 改名字也保留 kind，强制关闭 plan mode', (kind) => {
    const form = { name: '自定义', goal: '只补验 A7', templateId: kind, kind, ...withPrompt(goalDraft(plain('Verify.'), '只补验 A7')) };
    expect(newSessionRequest(form, { agent: 'codex', model: 'm', effort: null }, true, false)).toMatchObject({
      kind,
      templateId: kind,
      planMode: false,
      name: '自定义',
      prompt: 'Verify.\n\nGoal: 只补验 A7',
    });
  });
});


describe('「设计」模板', () => {
  const TEXTS = { skills: 'Design.\nUse the artifact-design skill.\n登录页\n', plain: 'Design.\nPage spec: …\n登录页\n' };
  const SEGMENTS = {
    skills: [{ variable: 'pageFormat', value: 'Design.\nUse the artifact-design skill.' }, { text: '\n' }, { variable: 'issueDescription', value: '登录页' }, { text: '\n' }],
    plain: [{ variable: 'pageFormat', value: 'Design.\nPage spec: …' }, { text: '\n' }, { variable: 'issueDescription', value: '登录页' }, { text: '\n' }],
  };
  const DRAFTS = { skills: draftFromSegments(SEGMENTS.skills), plain: draftFromSegments(SEGMENTS.plain) };
  const rendered = {
    name: 'design',
    text: TEXTS.skills,
    segments: SEGMENTS.skills,
    variables: [],
    purpose: 'design' as const,
    planMode: false,
    designSkills: true,
    designTexts: TEXTS,
    designSegments: SEGMENTS,
    selection: { agent: 'claude' as const, model: 'claude-opus-5-5', effort: null },
  };
  const claudeOn = { agent: 'claude' as const, designSkills: true };
  const claudeOff = { agent: 'claude' as const, designSkills: false };
  const codexOn = { agent: 'codex' as const, designSkills: true };

  it('templateDraft：带 purpose 和设计 skill 开关的默认值，正文是 Server 挑好的那一份，接默认 Goal 的 Goal 段', () => {
    expect(templateDraft(rendered, 'design', DESIGN_GOAL)).toEqual({
      name: '',
      templateId: 'design',
      goal: DESIGN_GOAL,
      ...withPrompt(goalDraft(DRAFTS.skills, DESIGN_GOAL)),
      purpose: 'design',
      designSkills: true,
    });
    expect(templateDraft({ ...rendered, text: TEXTS.plain, segments: SEGMENTS.plain, designSkills: false }, 'design', '')).toMatchObject({
      prompt: `${TEXTS.plain}\n\nGoal: `,
      designSkills: false,
    });
    expect(designDrafts(rendered)).toEqual(DRAFTS);
    expect(DRAFTS.skills.text).toBe(TEXTS.skills);
    const { designSkills: _unsaid, ...unsaid } = rendered;
    expect(templateDraft(unsaid, 'design', '').designSkills).toBe(true);
  });

  it('designDraft：Claude 且开着取带 skill 的，Claude 关着、用 Codex 都取页面规范的', () => {
    expect(designDraft(DRAFTS, claudeOn.agent, claudeOn.designSkills)).toBe(DRAFTS.skills);
    expect(designDraft(DRAFTS, claudeOff.agent, claudeOff.designSkills)).toBe(DRAFTS.plain);
    expect(designDraft(DRAFTS, codexOn.agent, codexOn.designSkills)).toBe(DRAFTS.plain);
  });

  const skillsDraft = goalDraft(DRAFTS.skills, '');
  const plainDraft = goalDraft(DRAFTS.plain, '');

  it('switchedDesignDraft：没改过时随开关换，来回都跟着', () => {
    const off = switchedDesignDraft(skillsDraft, DRAFTS, claudeOn, claudeOff);
    expect(off).toEqual(plainDraft);
    expect(switchedDesignDraft(off, DRAFTS, claudeOff, claudeOn)).toEqual(skillsDraft);
    const expanded = goalDraft({ ...DRAFTS.skills, tags: DRAFTS.skills.tags.map((tag) => ({ ...tag, expanded: true })) }, '');
    expect(switchedDesignDraft(expanded, DRAFTS, claudeOn, claudeOff)).toEqual(plainDraft);
  });

  it('switchedDesignDraft：没改过时随 Agent 换：Claude 换 Codex 变页面规范，换回来变回带 skill 的', () => {
    const codex = switchedDesignDraft(skillsDraft, DRAFTS, claudeOn, codexOn);
    expect(codex).toEqual(plainDraft);
    expect(switchedDesignDraft(codex, DRAFTS, codexOn, claudeOn)).toEqual(skillsDraft);
  });

  it('switchedDesignDraft：前后带不带 skill 一样（关着换 Codex、同一个 Agent 换模型）就不动', () => {
    expect(switchedDesignDraft(plainDraft, DRAFTS, claudeOff, codexOn)).toBe(plainDraft);
    expect(switchedDesignDraft(skillsDraft, DRAFTS, claudeOn, claudeOn)).toBe(skillsDraft);
  });

  it('switchedDesignDraft：删掉了空行、Goal: 和 Goal 标签，只留原设计正文：开关、Agent 怎么切都不再跟', () => {
    const bodyOnly = { ...DRAFTS.skills };
    expect(switchedDesignDraft(bodyOnly, DRAFTS, claudeOn, claudeOff)).toBe(bodyOnly);
    expect(switchedDesignDraft(bodyOnly, DRAFTS, claudeOn, codexOn)).toBe(bodyOnly);
  });

  it('switchedDesignDraft：填了 Goal 也随开关、Agent 换，Goal 段原样接回；改过正文或删了 Goal 标签就不再跟', () => {
    const goal = '请根据 Issue 的描述来进行设计';
    const skills = goalDraft(DRAFTS.skills, goal);
    const off = switchedDesignDraft(skills, DRAFTS, claudeOn, claudeOff);
    expect(off).toEqual(goalDraft(DRAFTS.plain, goal));
    expect(switchedDesignDraft(off, DRAFTS, claudeOff, claudeOn)).toEqual(skills);
    expect(switchedDesignDraft(skills, DRAFTS, claudeOn, codexOn)).toEqual(off);
    expect(switchedDesignDraft(skills, DRAFTS, claudeOn, claudeOn)).toBe(skills);
    for (const edited of [typedBefore(skills, '只看登录页。'), goalRemoved(skills)])
      expect(switchedDesignDraft(edited, DRAFTS, claudeOn, claudeOff)).toBe(edited);
  });

  it('switchedDesignDraft：改过（多一个字、少结尾的换行、清空）怎么切都原样留着', () => {
    for (const edited of [`${TEXTS.skills}只看登录页`, TEXTS.skills.trimEnd(), '', ' ']) {
      const draft = plain(edited);
      expect(switchedDesignDraft(draft, DRAFTS, claudeOn, claudeOff)).toBe(draft);
      expect(switchedDesignDraft(draft, DRAFTS, claudeOn, codexOn)).toBe(draft);
    }
    expect(switchedDesignDraft(DRAFTS.plain, DRAFTS, claudeOn, claudeOff)).toBe(DRAFTS.plain);
  });

  it('plan mode：设计固定关着，不能开；离开设计模板回到关着', () => {
    expect(planModeFixed({ purpose: 'design' })).toBe(false);
    expect(templatePlanMode(rendered, {}, true)).toBe(false);
    expect(templatePlanMode({ name: '', ...rendering('') }, { purpose: 'design' }, true)).toBe(false);
    expect(templatePlanMode({ name: 'rework', ...rendering('Fix.') }, { purpose: 'design' }, true)).toBe(false);
    expect(templatePlanMode({ name: 'rework', ...rendering('Fix.') }, {}, true)).toBe(true);
  });

  it('请求：模板身份 design、purpose design、designSkills 照开关、plan mode 写明关着；第一条消息是框里最后留下的全文，原样', () => {
    const selection = { agent: 'claude' as const, model: 'claude-opus-5-5', effort: null };
    const form = { ...templateDraft(rendered, 'design', DESIGN_GOAL), goal: ' 出两版 \n' };
    expect(newSessionRequest(form, selection, true, false)).toEqual({
      goal: ' 出两版 \n',
      templateId: 'design',
      prompt: `${TEXTS.skills}\n\nGoal:  出两版 \n`,
      agent: 'claude',
      model: 'claude-opus-5-5',
      effort: null,
      planMode: false,
      purpose: 'design',
      designSkills: true,
    });
    expect(newSessionRequest({ ...form, designSkills: false }, selection, false, true)).toMatchObject({ designSkills: false, interrupt: true });
    const other = { name: '', goal: 'g', ...withPrompt(goalDraft(EMPTY_DRAFT, 'g')) };
    for (const fields of [{}, { templateId: 'planning', purpose: 'planning' as const }, { templateId: 'review', kind: 'review' as const }])
      expect(newSessionRequest({ ...other, ...fields }, selection, false, false)).not.toHaveProperty('designSkills');
  });
});

describe('快捷返工（待你处理 → 返工）：简版有可见的默认 Goal，展开是同一份 Goal 和第一条消息', () => {
  const selection = { agent: 'claude' as const, model: 'claude-opus-5-5', effort: null };
  const REWORK = draftFromSegments([{ text: 'The work so far…\n' }, { variable: 'lastVerificationReport', value: '键盘挡住输入框' }]);
  const rendered = { name: 'rework', text: REWORK.text, segments: [{ text: 'The work so far…\n' }, { variable: 'lastVerificationReport', value: '键盘挡住输入框' }], variables: [] };
  const opened = templateDraft(rendered, 'rework', templateGoal('rework', true));

  it('直接开始：发出默认 Goal，第一条消息是「返工」提示词接 Goal: 按本次验证结果返工，Name 留给 Server，没有 title', () => {
    const request = newSessionRequest(opened, selection, false, false);
    expect(request).toEqual({
      goal: REWORK_GOAL,
      templateId: 'rework',
      prompt: `${REWORK.text}\n\nGoal: ${REWORK_GOAL}`,
      agent: 'claude',
      model: 'claude-opus-5-5',
      effort: null,
      planMode: false,
    });
  });

  it('在简版里改了 Goal 再开始：发出的全文写的是改后的 Goal，Goal 段只有一个', () => {
    const request = newSessionRequest({ ...opened, goal: '只修键盘挡住输入框' }, selection, false, false);
    expect(request.prompt).toBe(`${REWORK.text}\n\nGoal: 只修键盘挡住输入框`);
    expect(request.prompt.split('Goal: ')).toHaveLength(2);
  });

  it('展开（更多设置）：完整表单拿到同一份 Goal 和已经写好 Goal 的第一条消息，之后再改再发，也只组装这一次', () => {
    const quick = { ...opened, goal: '只修键盘挡住输入框' };
    const unfolded = { ...quick, ...withPrompt(sentDraft(quick)) };
    expect(unfolded.prompt).toBe(`${REWORK.text}\n\nGoal: 只修键盘挡住输入框`);
    expect(draftGoal(formDraft(unfolded))).toBe('只修键盘挡住输入框');
    const edited = { ...unfolded, ...promptEdited(typedBefore(formDraft(unfolded), '先跑一遍 e2e。'), unfolded.goal) };
    expect(newSessionRequest(edited, selection, false, false).prompt).toBe(`先跑一遍 e2e。${REWORK.text}\n\nGoal: 只修键盘挡住输入框`);
  });

  it('普通的新建会话在模板选择器里选「返工」：Goal 从空开始，填了才能开始', () => {
    const picked = templateDraft(rendered, 'rework', templateGoal('rework'));
    expect(picked.goal).toBe('');
    expect(picked.prompt).toBe(`${REWORK.text}\n\nGoal: `);
  });
});

describe('刷新前交接的草稿 keptNewSession', () => {
  const BODY = draftFromSegments([{ text: 'Design ' }, { variable: 'issueTitle', value: '登录' }, { text: '.' }]);

  it('留下模板身份、Goal、全文、标签的位置和展开（Goal 标签也在）', () => {
    const draft = goalExpanded(goalDraft(BODY, '只设计手机筛选器'));
    const kept = { name: '', templateId: 'design', goal: '只设计手机筛选器', ...withPrompt(draft), purpose: 'design', designSkills: false };
    expect(keptNewSession(JSON.parse(JSON.stringify(kept)))).toEqual({
      form: { name: '', templateId: 'design', goal: '只设计手机筛选器', ...withPrompt(draft), purpose: 'design', designSkills: false, goalWritten: true },
      planMode: false,
      goalMissing: false,
    });
  });

  it('删了 Goal 标签的草稿：恢复成删后的样子，Goal 还在', () => {
    const removed = goalRemoved(goalDraft(BODY, '只设计手机筛选器'));
    const kept = keptNewSession({ name: 'mine', templateId: 'stp_01JABCDEFGHJKMNPQRSTVWXYZ0', goal: '只设计手机筛选器', ...withPrompt(removed) });
    expect(kept?.form).toEqual({ name: 'mine', templateId: 'stp_01JABCDEFGHJKMNPQRSTVWXYZ0', goal: '只设计手机筛选器', ...withPrompt(removed), goalWritten: true });
    expect(draftGoal(formDraft(kept!.form))).toBeUndefined();
  });

  it('加 Goal 之前的旧草稿（有 title、没有 Goal）：全文原样留着、不加 Goal 段，Goal 空着，标出要补填', () => {
    const tags = [{ from: 4, to: 6, name: 'issueTitle', value: '登录', expanded: false }];
    const kept = keptNewSession({ name: 'r', title: '修计数', prompt: 'Fix 登录.', tags });
    expect(kept).toEqual({
      form: { name: 'r', templateId: 'blank', goal: '', prompt: 'Fix 登录.', tags },
      planMode: false,
      goalMissing: true,
    });
    expect(keptNewSession({ name: 'v', title: '', prompt: 'p', kind: 'verification' })?.form.templateId).toBe('verification');
    expect(keptNewSession({ name: 'p', title: '', prompt: '', purpose: 'planning' })?.form.templateId).toBe('planning');
  });

  it('模板身份不认得（不是 Server 收的形状）：照 kind、purpose 推，都没有当作空白', () => {
    expect(keptNewSession({ name: '', templateId: 'stp_x;drop', goal: 'g', prompt: 'p' })?.form.templateId).toBe('blank');
    expect(keptNewSession({ name: '', templateId: 7, goal: 'g', prompt: 'p', kind: 'review' })?.form.templateId).toBe('review');
  });

  it('设计模板：连设计 skill 开关一起留下，开着、关着都是；没说开是关的不认，不猜', () => {
    for (const designSkills of [true, false])
      expect(keptNewSession({ name: '', goal: 'g', prompt: '出两版', purpose: 'design', designSkills })?.form).toMatchObject({ purpose: 'design', designSkills });
    expect(keptNewSession({ name: '', goal: 'g', prompt: 'p', purpose: 'design' })).toBeUndefined();
    expect(keptNewSession({ name: '', goal: 'g', prompt: 'p', purpose: 'design', designSkills: 'on' })).toBeUndefined();
  });

  it('对不上第一条消息的标签只丢标签、留文字；规划的 plan mode 不说时开着；形状不对的不认', () => {
    expect(keptNewSession({ name: 'r', goal: 'g', prompt: 'Fix', tags: BODY.tags })?.form.tags).toEqual([]);
    expect(keptNewSession({ name: '', goal: 'g', prompt: '', purpose: 'planning' })?.planMode).toBe(true);
    expect(keptNewSession({ name: '', goal: 'g', prompt: '', purpose: 'planning', planMode: false })?.planMode).toBe(false);
    expect(keptNewSession({ name: 'r', goal: 'g', prompt: 'p', designSkills: true })?.form).not.toHaveProperty('designSkills');
    expect(keptNewSession({ name: 'r', goal: 'g', prompt: 'p', purpose: 'default' })).toBeUndefined();
    expect(keptNewSession({ name: 'r', goal: 'g', prompt: 'p', kind: 'manual' })).toBeUndefined();
    expect(keptNewSession({ name: 'r', goal: 3, prompt: 'p' })).toBeUndefined();
    expect(keptNewSession(null)).toBeUndefined();
  });

  it('formWritten：只展开了空 Goal 标签也留（恢复后还展开着）', () => {
    const blank = templateDraft({ name: '', text: '', segments: [], variables: [] }, 'blank', '');
    expect(formWritten({ ...blank, ...withPrompt(goalExpanded(formDraft(blank))) })).toBe(true);
  });

  it('formWritten：主动清空了 Goal 的空白表单也留，刷新后还记得 Goal 是你清空的（R3-16）', () => {
    const blank = templateDraft({ name: '', text: '', segments: [], variables: [] }, 'blank', '');
    expect(formWritten({ ...blank, goalWritten: true })).toBe(true);
  });

  it('Agent 配置跟着交接（设计的正文是按它填的）；形状不对的只丢配置，草稿照样恢复；以前的草稿没有就不给（R3-17）', () => {
    const selection = { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' };
    expect(keptNewSession({ name: '', goal: 'g', prompt: 'p', selection })?.selection).toEqual(selection);
    expect(keptNewSession({ name: '', goal: 'g', prompt: 'p', selection: { ...selection, effort: null } })?.selection).toEqual({
      ...selection,
      effort: null,
    });
    for (const broken of [{ ...selection, agent: 'gemini' }, { ...selection, model: 3 }, { ...selection, effort: 1 }, 'claude'])
      expect(keptNewSession({ name: '', goal: 'g', prompt: 'p', selection: broken })).toMatchObject({ form: { prompt: 'p' }, selection: undefined });
    expect(keptNewSession({ name: '', goal: 'g', prompt: 'p' })?.selection).toBeUndefined();
  });

  describe('连同上次模板填的内容一起交接（开关、换模板照旧判断）', () => {
    const PLANNING = draftFromSegments([{ text: 'This is a planning session.\n\n' }, { variable: 'issueDescription', value: '登录页' }, { text: '\n' }]);
    const planned = templateDraft({ name: 'planning', ...rendering(''), purpose: 'planning', planMode: true }, 'planning', '');
    const base: TemplateBase = {
      filled: planned,
      planning: PLANNING,
      variables: [{ name: 'issueDescription', description: 'Issue 的描述' }],
      title: '规划',
    };
    /** As the dialog hands it over: through JSON. */
    const handed = (form: NewSessionForm, extra: object = {}) =>
      keptNewSession(JSON.parse(JSON.stringify({ ...form, planMode: true, base, ...extra })));

    it('留下上次渲染的模板内容、你写没写过 Goal；恢复后 Goal 只填了的草稿关 plan mode 照样换成规划提示词', () => {
      const form = { ...planned, goal: '只规划导出', ...withPrompt(goalDraft(EMPTY_DRAFT, '只规划导出')), goalWritten: true };
      const kept = handed(form)!;
      expect(kept.base).toEqual(base);
      expect(kept.form.goalWritten).toBe(true);
      const off = switchedPlanningDraft(formDraft(kept.form), kept.base!.planning!, false);
      expect(off).toEqual(goalDraft(PLANNING, '只规划导出'));
    });

    it('恢复后：手改过正文、删了 Goal 标签的，开关照旧不动；没改过的换模板不用问', () => {
      const typed = { ...planned, ...withPrompt(typedBefore(formDraft(planned), '按 #1 的结论')) };
      const typedBack = handed(typed)!;
      expect(switchedPlanningDraft(formDraft(typedBack.form), typedBack.base!.planning!, false)).toEqual(formDraft(typedBack.form));
      const removed = { ...planned, ...withPrompt(goalRemoved(formDraft(planned))) };
      const removedBack = handed(removed)!;
      expect(switchedPlanningDraft(formDraft(removedBack.form), removedBack.base!.planning!, false)).toEqual(formDraft(removedBack.form));
      const untouched = handed(planned)!;
      expect(draftEdited(untouched.form, untouched.base!.filled)).toBe(false);
    });

    it('设计：两份草稿都交接；形状不对或模板对不上的不认，只丢这一份，草稿本身照样恢复', () => {
      const DESIGN = { skills: draftFromSegments([{ text: 'Use skill.\n' }]), plain: draftFromSegments([{ text: 'Page spec.\n' }]) };
      const designed = { ...templateDraft({ name: 'design', ...rendering('Use skill.\n'), purpose: 'design', designSkills: true }, 'design', DESIGN_GOAL) };
      const kept = keptNewSession(JSON.parse(JSON.stringify({ ...designed, base: { filled: designed, design: DESIGN, variables: [] } })))!;
      expect(kept.base?.design).toEqual(DESIGN);
      for (const broken of [{ filled: designed, design: { skills: 'x' }, variables: [] }, { filled: designed, variables: 'x' }, { filled: planned, variables: [] }, 3])
        expect(keptNewSession({ ...designed, base: broken })).toMatchObject({ form: { prompt: designed.prompt }, base: undefined });
    });

    it('newSessionHandover 写明 Goal 是不是你写的，两种都写；恢复时照写的认，不按模板的默认值推（R3-16）', () => {
      const unfolded = templateDraft({ name: 'rework', ...rendering('Fix.') }, 'rework', REWORK_GOAL);
      const back = (form: NewSessionForm) =>
        keptNewSession(JSON.parse(JSON.stringify(newSessionHandover(form, { planMode: false, base: undefined, selection: null }))))!;
      expect(newSessionHandover(unfolded, { planMode: false, base: undefined, selection: null })).toMatchObject({ goalWritten: false });
      expect(back(unfolded).form.goalWritten).toBeUndefined();
      expect(back({ ...unfolded, goal: '', goalWritten: true }).form).toMatchObject({ goal: '', goalWritten: true });
      const selection = { agent: 'codex' as const, model: 'gpt-6.1-sol', effort: null };
      const planningBack = keptNewSession(
        JSON.parse(JSON.stringify(newSessionHandover(planned, { planMode: false, base, selection }))),
      )!;
      expect(planningBack).toMatchObject({ planMode: false, base, selection });
    });

    it('T4 留下的草稿（没有模板内容、没说 Goal 是不是你写的）：和模板预填不同的 Goal 当作你写的', () => {
      expect(keptNewSession({ ...planned, goal: '只规划导出' })!.form.goalWritten).toBe(true);
      expect(keptNewSession({ name: '', templateId: 'design', goal: DESIGN_GOAL, prompt: 'p', purpose: 'design', designSkills: true })!.form.goalWritten).toBeUndefined();
      expect(keptNewSession({ name: 'r', title: '修计数', prompt: 'Fix.' })!.form.goalWritten).toBeUndefined();
    });
  });

  it('formWritten：空白刚打开的样子不留；写了 Goal、Name、Goal: 前的字，删了 Goal 标签，或换了模板都留', () => {
    const blank = templateDraft({ name: '', ...rendering('') }, BLANK_TEMPLATE, '');
    expect(formWritten(blank)).toBe(false);
    expect(formWritten({ ...blank, goal: '只验证导出' })).toBe(true);
    expect(formWritten({ ...blank, name: 'fix' })).toBe(true);
    expect(formWritten({ ...blank, ...withPrompt(typedBefore(formDraft(blank), '先读。')) })).toBe(true);
    expect(formWritten({ ...blank, ...withPrompt(goalRemoved(formDraft(blank))) })).toBe(true);
    expect(formWritten(templateDraft({ name: 'rework', ...rendering('Fix.') }, 'rework', ''))).toBe(true);
  });
});
