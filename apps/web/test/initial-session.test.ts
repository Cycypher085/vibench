import { describe, expect, it } from 'vitest';
import {
  configNote,
  configTitle,
  firstMessageLine,
  INITIAL_KIND_NAMES,
  INITIAL_KIND_NOTES,
  INITIAL_KIND_TAGLINES,
  INITIAL_KINDS,
  initialSessionLabel,
  initialSetting,
  issuePreviewInput,
  lacksPlanMode,
  PLAN_MODE_LACKING_NOTE,
  PLAN_MODE_NOTE,
  planModeSent,
  previewOriginNote,
  startedConfigLine,
  usesDesignSkills,
  withKind,
} from '../src/lib/initial-session.ts';
import { agentDirectory } from '../src/storybook/fixtures.ts';
import { issue } from './support/items.ts';

// 初始会话 (session-kinds spec A「初始会话」「三种初始会话发什么」「Issue 上怎么显示」): the three
// kinds with what each says on its card and under it, what the first message is, how an issue names
// its initial session, and what the form's preview asks the server for. The server composes the
// message (kb/docs/server-api.md); the web only says which way it goes.

const claude = { initialKind: 'design', agent: 'claude', planMode: true, designSkills: true } as const;

describe('三张卡片', () => {
  it('规划、设计、默认排成一行；新 Issue 默认是规划（卡片上不写「默认」字样，名字就是类型）', () => {
    expect(INITIAL_KINDS).toEqual(['planning', 'design', 'default']);
    expect(INITIAL_KINDS.map((kind) => INITIAL_KIND_NAMES[kind])).toEqual(['规划', '设计', '默认']);
    expect(INITIAL_KINDS.map((kind) => INITIAL_KIND_TAGLINES[kind])).toEqual([
      '先出 plan 再执行',
      '出几版设计稿',
      '原样交给 Agent',
    ]);
  });

  it('卡片下面一句话说明选中的类型做什么', () => {
    expect(INITIAL_KIND_NOTES).toEqual({
      planning: 'Agent 先写 plan、不改代码；你在审阅页批注、发回，满意了点「执行」另开一条执行会话。',
      design: '按描述出几版设计稿，交成产物给你挑，不改项目代码。',
      default: '不加提示词和配置，把 Issue 的描述原样交给 Agent，由它自己决定怎么做：直接开发、先和你讨论都行。',
    });
  });

  it('配置卡片的标题随类型变，说明在启动后换成不能再改', () => {
    expect(INITIAL_KINDS.map(configTitle)).toEqual(['规划会话的配置', '设计会话的配置', '默认会话的配置']);
    expect(configNote(false)).toBe('启动时按这里开第一条会话：用哪个模型、怎么开、首条消息发什么');
    expect(configNote(true)).toBe('第一条会话已按这里开出，启动后不能再改');
  });
});

describe('设计 skill 只在用 Claude 的设计会话上', () => {
  it('Claude、开着：带；关了，或用 Codex，或不是设计会话：不带', () => {
    expect(usesDesignSkills(claude)).toBe(true);
    expect(usesDesignSkills({ ...claude, designSkills: false })).toBe(false);
    expect(usesDesignSkills({ ...claude, agent: 'codex' })).toBe(false);
    expect(usesDesignSkills({ ...claude, initialKind: 'planning' })).toBe(false);
  });
});

describe('首条消息一行', () => {
  it('规划开 plan mode：描述原文，以 plan mode 启动', () => {
    expect(firstMessageLine({ ...claude, initialKind: 'planning' })).toEqual({
      text: '描述原文，以 plan mode 启动',
      prompt: null,
    });
  });

  it('规划关 plan mode：按「规划」提示词生成，带提示词链接（spec B）', () => {
    expect(firstMessageLine({ ...claude, initialKind: 'planning', planMode: false })).toEqual({
      text: '按「规划」提示词生成，描述原样代入',
      prompt: 'planning',
    });
  });

  it('设计，带不带设计 skill、用不用 Codex：都按「设计」提示词生成，带提示词链接', () => {
    const rendered = { text: '按「设计」提示词生成，描述原样代入', prompt: 'design' };
    expect(firstMessageLine(claude)).toEqual(rendered);
    expect(firstMessageLine({ ...claude, designSkills: false })).toEqual(rendered);
    expect(firstMessageLine({ ...claude, agent: 'codex' })).toEqual(rendered);
  });

  it('默认：描述原文，不管 plan mode 和设计 skill 开着与否', () => {
    expect(firstMessageLine({ ...claude, initialKind: 'default' })).toEqual({ text: '描述原文', prompt: null });
  });
});

describe('切换类型', () => {
  it('plan mode 和设计 skill 各自保留自己的值，切回来不变', () => {
    const designOff = { initialKind: 'design', agent: 'claude', planMode: true, designSkills: false } as const;
    const toDefault = withKind(designOff, 'default');
    expect(toDefault).toEqual({ ...designOff, initialKind: 'default' });
    expect(withKind(withKind(toDefault, 'planning'), 'design')).toEqual(designOff);
  });

  it('规划的 plan mode 能关了：切到规划时 plan mode 也是它自己的值，关着的照样关着', () => {
    const old = { initialKind: 'default', agent: 'claude', planMode: false, designSkills: true } as const;
    expect(withKind(old, 'planning')).toEqual({ ...old, initialKind: 'planning' });
    expect(withKind({ ...old, planMode: true }, 'planning')).toEqual({
      ...old,
      initialKind: 'planning',
      planMode: true,
    });
  });

  it('表单的初始会话一组：照表单填的，没填的按新 Issue 的默认（规划、设计 skill 开），Agent 是模型配置选的', () => {
    expect(initialSetting({ initialKind: 'design', planMode: false, designSkills: false }, 'codex')).toEqual({
      initialKind: 'design',
      agent: 'codex',
      planMode: false,
      designSkills: false,
    });
    expect(initialSetting({ planMode: true }, 'claude')).toEqual({
      initialKind: 'planning',
      agent: 'claude',
      planMode: true,
      designSkills: true,
    });
  });
});

describe('plan mode 的开关和 Agent 的能力（spec B「在哪关 plan mode」）', () => {
  const lacking = () => {
    const entries = agentDirectory();
    entries.find((entry) => entry.agent === 'codex')!.capabilities.planMode = false;
    return entries;
  };

  it('开关下的说明写明开、关各是什么', () => {
    expect(PLAN_MODE_NOTE).toBe(
      '开：Agent 自己的 plan mode，交出 plan 后等你审阅。关：用「规划」提示词，写好的 plan 由 Reporter 交上来，一样能批注、执行。',
    );
  });

  it('设备的目录说所选 Agent 不支持 plan mode 时才算不支持；目录还没读到、没有这个 Agent，都不算', () => {
    expect(lacksPlanMode(lacking(), 'codex')).toBe(true);
    expect(lacksPlanMode(lacking(), 'claude')).toBe(false);
    expect(lacksPlanMode(agentDirectory(), 'codex')).toBe(false);
    expect(lacksPlanMode(undefined, 'codex')).toBe(false);
    expect(
      lacksPlanMode(
        agentDirectory().filter((entry) => entry.agent === 'claude'),
        'codex',
      ),
    ).toBe(false);
    expect(PLAN_MODE_LACKING_NOTE).toBe('这个 Agent 不支持 plan mode，用「规划」提示词');
  });

  it('发出的 plan mode：照开关；所选 Agent 不支持时关着，开关原来的值留着，换回支持的 Agent 又是它', () => {
    expect(planModeSent(true, false)).toBe(true);
    expect(planModeSent(false, false)).toBe(false);
    expect(planModeSent(true, true)).toBe(false);
    expect(planModeSent(false, true)).toBe(false);
  });

  it('不支持时首条消息一行和关着一样：按「规划」提示词生成', () => {
    const setting = { ...claude, initialKind: 'planning', agent: 'codex', planMode: planModeSent(true, true) } as const;
    expect(firstMessageLine(setting)).toEqual({ text: '按「规划」提示词生成，描述原样代入', prompt: 'planning' });
  });
});

describe('Issue 上的显示名', () => {
  it('规划 · plan mode、设计 · 设计 skill、设计、默认', () => {
    expect(initialSessionLabel(issue({ run: { initialKind: 'planning', planMode: true } }).run)).toBe('规划 · plan mode');
    expect(initialSessionLabel(issue({ run: { initialKind: 'design', designSkills: true, agent: 'claude' } }).run)).toBe(
      '设计 · 设计 skill',
    );
    expect(initialSessionLabel(issue({ run: { initialKind: 'design', designSkills: false } }).run)).toBe('设计');
    expect(
      initialSessionLabel(issue({ run: { initialKind: 'design', designSkills: true, agent: 'codex', model: 'gpt-6' } }).run),
    ).toBe('设计');
    expect(initialSessionLabel(issue({ run: { initialKind: 'default', planMode: true } }).run)).toBe('默认');
  });

  it('升级上来的 Issue：开着 plan mode 的是规划，没开的是默认', () => {
    expect(initialSessionLabel(issue({ run: { initialKind: 'planning', planMode: true } }).run)).toBe('规划 · plan mode');
    expect(initialSessionLabel(issue({ run: { initialKind: 'default', planMode: false } }).run)).toBe('默认');
  });

  it('已启动只读时的配置一行：Agent · 模型 · effort，再加开法', () => {
    expect(
      startedConfigLine(
        issue({ run: { initialKind: 'planning', planMode: true, agent: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' } }).run,
      ),
    ).toBe('Claude 订阅 · claude-opus-5-5 · xhigh · plan mode');
    expect(
      startedConfigLine(
        issue({ run: { initialKind: 'design', designSkills: true, agent: 'claude', model: 'claude-opus-5-5', effort: null } }).run,
      ),
    ).toBe('Claude 订阅 · claude-opus-5-5 · 默认 · 设计 skill');
    expect(startedConfigLine(issue({ run: { initialKind: 'default', agent: 'codex', model: 'gpt-6', effort: 'high' } }).run)).toBe(
      'Codex · gpt-6 · high',
    );
  });
});

describe('表单里的预览', () => {
  const form = {
    title: '登录页',
    description: ' 描述 \n',
    extraRequirements: '',
    initialKind: 'design',
    designSkills: false,
    planMode: true,
  } as const;

  it('带上类型、plan mode、设计 skill、Agent、标题和额外验收要求，描述原样；空的额外验收要求是 null', () => {
    expect(issuePreviewInput(form, 'codex')).toEqual({
      description: ' 描述 \n',
      initialKind: 'design',
      planMode: true,
      designSkills: false,
      agent: 'codex',
      title: '登录页',
      extraRequirements: null,
    });
  });

  it('规划关 plan mode：预览照样带上 plan mode，Server 按规划提示词渲染', () => {
    expect(issuePreviewInput({ ...form, initialKind: 'planning', planMode: false }, 'claude')).toMatchObject({
      initialKind: 'planning',
      planMode: false,
    });
  });

  it('草稿带上 Issue 的 id，Server 用它的其他值渲染', () => {
    expect(issuePreviewInput({ ...form, extraRequirements: '截图' }, 'claude', 'iss_1')).toMatchObject({
      extraRequirements: '截图',
      issueId: 'iss_1',
    });
  });

  it('按设计、规划提示词生成的预览要写明；描述原文不写', () => {
    expect(previewOriginNote({ text: 'x', origin: 'design' })).toBe('按设计提示词生成');
    expect(previewOriginNote({ text: 'x', origin: 'planning' })).toBe('按规划提示词生成');
    expect(previewOriginNote({ text: 'x' })).toBeUndefined();
  });
});
