import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { PromptView, PromptVariable, SessionTemplate, WorkbenchList } from '../src/lib/api/types.ts';
import { followUpDefaultText } from '../src/lib/follow-ups.ts';
import {
  changedAt,
  checkPrompt,
  checkTemplate,
  customizedNote,
  firstLine,
  groupPrompts,
  insertVariable,
  PROMPT_GROUPS,
  previewIssues,
  promptAudience,
  REQUIRED_VARIABLES,
  spaced,
} from '../src/lib/prompts.ts';
import { queryKeys } from '../src/lib/query-keys.ts';
import { ServerSync } from '../src/lib/sync.ts';
import { issue, project, worktree } from '../src/storybook/fixtures.ts';

// The prompts page (worktree PRD「提示词页」, kb/docs/server-api.md「提示词」): what stops a prompt
// from being saved, said before the server says it; a variable put in where the caret is; the
// worktree issues a preview can take its values from; whether the user changed the default.

const VARIABLES: PromptVariable[] = ['issueId', 'phase', 'branch', 'target', 'projectPath'].map((name) => ({
  name,
  description: name,
}));

describe('能不能保存 checkPrompt（规则和 Server 的一样）', () => {
  it('有字、变量都认识：可以保存，没有提示', () => {
    expect(checkPrompt('Merge {{branch}} into {{target}}.', VARIABLES)).toEqual({
      ok: true,
      blank: false,
      unknown: [],
      missing: [],
      hint: undefined,
    });
  });

  it('空的或只有空白：不能保存，提示和 Server 的说法一样', () => {
    for (const content of ['', '  \n\t ']) {
      expect(checkPrompt(content, VARIABLES)).toEqual({
        ok: false,
        blank: true,
        unknown: [],
        missing: [],
        hint: '提示词不能为空或只有空白',
      });
    }
  });

  it('不存在的变量：去重后按出现的顺序全部点名，说法和 Server 的 400 一样', () => {
    expect(checkPrompt('{{targetBranch}} then {{nope}}, {{ nope }} and {{target}}', VARIABLES)).toEqual({
      ok: false,
      blank: false,
      unknown: ['targetBranch', 'nope'],
      missing: [],
      hint: '提示词里有不存在的变量：{{targetBranch}}、{{nope}}',
    });
  });

  it('规划、设计必须带 {{issueDescription}}，执行必须带 {{plan}}；别的提示词没有必填变量', () => {
    expect(REQUIRED_VARIABLES).toEqual({
      planning: ['issueDescription'],
      design: ['issueDescription'],
      execute: ['plan'],
    });
    const template = [
      { name: 'issueDescription', description: '' },
      { name: 'issueTitle', description: '' },
    ];
    expect(checkPrompt('Design {{issueTitle}}.', template, REQUIRED_VARIABLES.design)).toEqual({
      ok: false,
      blank: false,
      unknown: [],
      missing: ['issueDescription'],
      hint: '提示词里必须有 {{issueDescription}}',
    });
    // Spaces inside the braces count, as for any variable.
    expect(checkPrompt('Design:\n{{ issueDescription }}', template, REQUIRED_VARIABLES.design).ok).toBe(true);
    const execute = [
      { name: 'plan', description: '' },
      { name: 'planTranscriptNote', description: '' },
    ];
    expect(checkPrompt('Implement it.{{planTranscriptNote}}', execute, REQUIRED_VARIABLES.execute).hint).toBe(
      '提示词里必须有 {{plan}}',
    );
    expect(checkPrompt('Merge {{branch}}.', VARIABLES, REQUIRED_VARIABLES.merge).ok).toBe(true);
  });

  it('和 Server 同一个次序：空白最先，再说缺的第一个必填变量，最后是不存在的变量', () => {
    const template = [{ name: 'issueDescription', description: '' }];
    expect(checkPrompt('{{nope}}', template, ['issueDescription'])).toMatchObject({
      unknown: ['nope'],
      missing: ['issueDescription'],
      hint: '提示词里必须有 {{issueDescription}}',
    });
    expect(checkPrompt('{{nope}} {{issueDescription}}', template, ['issueDescription']).hint).toBe(
      '提示词里有不存在的变量：{{nope}}',
    );
    expect(checkPrompt(' ', template, ['issueDescription']).hint).toBe('提示词不能为空或只有空白');
  });

  it('括号里可以有空格；别的花括号是普通文字，不算变量', () => {
    expect(checkPrompt('{{ target }} {{.Name}} {{}} {{ two words }} {{1st}} {target}', VARIABLES).ok).toBe(true);
  });

  it('不裁剪：首尾的空白不影响判断', () => {
    expect(checkPrompt('\n  {{branch}}  \n', VARIABLES).ok).toBe(true);
  });
});

describe('点击插入变量 insertVariable', () => {
  it('插在光标处，光标移到插入的变量之后', () => {
    expect(insertVariable('Merge into .', 11, 11, 'target')).toEqual({
      content: 'Merge into {{target}}.',
      caret: 21,
    });
  });

  it('选中了一段文字时替换它', () => {
    expect(insertVariable('Merge into main.', 11, 15, 'target')).toEqual({
      content: 'Merge into {{target}}.',
      caret: 21,
    });
  });

  it('选区反着给也照样替换', () => {
    expect(insertVariable('Merge into main.', 15, 11, 'target').content).toBe('Merge into {{target}}.');
  });

  it('空内容、光标在末尾', () => {
    expect(insertVariable('', 0, 0, 'issueId')).toEqual({ content: '{{issueId}}', caret: 11 });
    expect(insertVariable('Issue ', 6, 6, 'issueId')).toEqual({ content: 'Issue {{issueId}}', caret: 17 });
  });

  it('光标超出内容长度时插在末尾', () => {
    expect(insertVariable('ab', 9, 9, 'phase')).toEqual({ content: 'ab{{phase}}', caret: 11 });
  });
});

describe('预览可以选的 Issue previewIssues', () => {
  const shop = project({ id: 'prj_shop', name: 'shop-api' });
  const docs = project({ id: 'prj_docs', name: 'docs' });
  const card = (changes: Parameters<typeof issue>[0]) => ({
    issue: issue({ number: 12, ...changes }),
    glance: { category: { name: 'In Progress', type: 'in_progress' }, dependencies: [] },
  });

  it('合并只列有 worktree 的 Issue，按项目的顺序，同一项目里最近更新的在前；别的提示词列全部', () => {
    const list = {
      projects: [shop, docs],
      cards: [
        card({
          id: 'iss_main',
          projectId: 'prj_shop',
          updatedAt: '2026-10-22T07:00:00.000Z',
          run: {
            workspace: 'main',
            worktree: null,
          },
        }),
        card({
          id: 'iss_draft',
          projectId: 'prj_shop',
          updatedAt: '2026-10-20T07:00:00.000Z',
          run: {
            workspace: 'worktree',
            worktree: null,
          },
        }),
        card({
          id: 'iss_docs',
          projectId: 'prj_docs',
          title: '文档',
          updatedAt: '2026-10-22T09:00:00.000Z',
          run: {
            workspace: 'worktree',
            worktree: worktree({ branch: 'vibench/iss_docs' }),
          },
        }),
        card({
          id: 'iss_old',
          projectId: 'prj_shop',
          title: '旧的',
          updatedAt: '2026-10-21T09:00:00.000Z',
          run: {
            workspace: 'worktree',
            worktree: worktree({ branch: 'vibench/iss_old' }),
          },
        }),
        card({
          id: 'iss_new',
          projectId: 'prj_shop',
          title: '新的',
          updatedAt: '2026-10-22T08:00:00.000Z',
          run: {
            workspace: 'worktree',
            worktree: worktree({ branch: 'vibench/iss_new' }),
          },
        }),
      ],
    } as WorkbenchList;
    expect(previewIssues(list, 'merge')).toEqual([
      { number: 12, id: 'iss_new', title: '新的', project: 'shop-api', branch: 'vibench/iss_new' },
      { number: 12, id: 'iss_old', title: '旧的', project: 'shop-api', branch: 'vibench/iss_old' },
      { number: 12, id: 'iss_docs', title: '文档', project: 'docs', branch: 'vibench/iss_docs' },
    ]);
    // So does the rebase prompt.
    expect(previewIssues(list, 'rebase')).toEqual(previewIssues(list, 'merge'));
    // The merge prompt needs a worktree; the session note, the rework prompt and the session
    // templates are rendered for any issue: every one is offered, a worktree's with its branch.
    expect(previewIssues(list, 'rework')).toEqual(previewIssues(list, 'design'));
    expect(previewIssues(list, 'rework')).toEqual([
      { number: 12, id: 'iss_new', title: '新的', project: 'shop-api', branch: 'vibench/iss_new' },
      { number: 12, id: 'iss_main', title: '登录接口', project: 'shop-api', branch: null },
      { number: 12, id: 'iss_old', title: '旧的', project: 'shop-api', branch: 'vibench/iss_old' },
      { number: 12, id: 'iss_draft', title: '登录接口', project: 'shop-api', branch: null },
      { number: 12, id: 'iss_docs', title: '文档', project: 'docs', branch: 'vibench/iss_docs' },
    ]);
  });

  it('执行只列有 plan 的 Issue：按最新一版 plan 渲染', () => {
    const card = (id: string, plan?: { itemId: string; version: number; title: string | null }) => ({
      issue: issue({ id, number: 3, projectId: 'prj_shop', title: id }),
      glance: { category: { name: 'In Progress', type: 'in_progress' }, dependencies: [], ...(plan && { plan }) },
    });
    const list = {
      projects: [shop],
      cards: [card('iss_plan', { itemId: 'ii_1', version: 2, title: 'Plan' }), card('iss_none')],
    } as WorkbenchList;
    expect(previewIssues(list, 'execute').map((held) => held.id)).toEqual(['iss_plan']);
  });

  it('还没读到 Issue 时没有可选的', () => {
    expect(previewIssues(undefined, 'rework')).toEqual([]);
  });
});

describe('会话模板能不能保存 checkTemplate（规则和 Server 的一样）', () => {
  const template = (changes: Partial<SessionTemplate>): SessionTemplate => ({
    id: 'stp_1',
    builtin: false,
    title: '补测试',
    sessionName: 'tests',
    content: '给 {{issueTitle}} 补测试。',
    variables: VARIABLES,
    updatedAt: '2026-10-22T08:00:00.000Z',
    ...changes,
  });
  const templates = [
    template({ id: 'rework', builtin: true, title: '返工', sessionName: 'rework', updatedAt: null }),
    template({}),
  ];
  const input = { title: '加一轮测试', sessionName: 'tests', content: '给 {{issueId}} 补测试。' };

  it('三项都填好、模板名没人用：可以保存，没有提示', () => {
    expect(checkTemplate(input, templates, VARIABLES)).toEqual({ ok: true, invalid: [], hint: undefined });
  });

  it('还有空着的：不能保存，不标红，说要填什么', () => {
    const hint = '填好模板名、默认的会话 name 和正文才能保存。';
    for (const changes of [{ title: '' }, { sessionName: '' }, { content: '' }]) {
      expect(checkTemplate({ ...input, ...changes }, templates, VARIABLES)).toEqual({ ok: false, invalid: [], hint });
    }
  });

  it('只有空白：标出是哪一项', () => {
    expect(checkTemplate({ ...input, title: ' \n' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['title'],
      hint: '模板名不能只有空白。',
    });
    expect(checkTemplate({ ...input, sessionName: '　' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['sessionName'],
      hint: '默认的会话 name 不能只有空白。',
    });
    expect(checkTemplate({ ...input, content: ' \n ' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['content'],
      hint: '提示词不能为空或只有空白',
    });
  });

  it('模板名一行、最多 100 个字符；默认的会话 name 一行、最多 24 个字符（按看到的字符数）', () => {
    expect(
      checkTemplate({ ...input, title: '字'.repeat(100), sessionName: '🔒'.repeat(24) }, templates, VARIABLES).ok,
    ).toBe(true);
    expect(checkTemplate({ ...input, title: '字'.repeat(101) }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['title'],
      hint: '模板名不能超过 100 个字符，现在有 101 个。',
    });
    expect(checkTemplate({ ...input, title: '两\n行' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['title'],
      hint: '模板名只能是一行。',
    });
    expect(checkTemplate({ ...input, sessionName: 'n'.repeat(25) }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['sessionName'],
      hint: '默认的会话 name 不能超过 24 个字符，现在有 25 个。',
    });
  });

  it('不存在的变量：说法和 Server 的 400 一样', () => {
    expect(checkTemplate({ ...input, content: '{{branch}}' }, templates, VARIABLES).ok).toBe(true);
    expect(checkTemplate({ ...input, content: '{{nope}}' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['content'],
      hint: '提示词里有不存在的变量：{{nope}}',
    });
  });

  it('模板名和别的模板一字不差（内置的「返工」也算）：不能保存；修改时保留自己原来的名字可以', () => {
    expect(checkTemplate({ ...input, title: '返工' }, templates, VARIABLES)).toEqual({
      ok: false,
      invalid: ['title'],
      hint: '已经有叫「返工」的模板了，换一个名字。',
    });
    expect(checkTemplate({ ...input, title: '补测试' }, templates, VARIABLES).ok).toBe(false);
    expect(checkTemplate({ ...input, title: '补测试' }, templates, VARIABLES, 'stp_1').ok).toBe(true);
    // Exactly as written: spaces around it or another case is another name, as the server compares them.
    expect(checkTemplate({ ...input, title: ' 返工' }, templates, VARIABLES).ok).toBe(true);
    // The list not read yet: the server still says so (409 template_title_taken).
    expect(checkTemplate({ ...input, title: '返工' }, undefined, VARIABLES).ok).toBe(true);
  });
});

describe('是否改过默认值 customizedNote', () => {
  const now = new Date('2026-10-22T10:00:00');
  const view = (changes: Partial<PromptView>): PromptView => ({
    key: 'merge',
    title: '合并',
    purpose: '',
    content: 'x',
    defaultContent: 'x',
    customized: false,
    updatedAt: null,
    variables: [],
    ...changes,
  });

  it('没改过：用的是默认内容', () => {
    expect(customizedNote(view({}), now)).toBe('用的是默认内容');
  });

  it('改过：写明修改时间，一小时内说几分钟前，今天说几小时前，一周内说昨天、几天前，更早说哪天', () => {
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-22T09:59:40' }), now)).toBe('修改于 刚刚');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-22T09:10:00' }), now)).toBe('修改于 50 分钟前');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-22T07:05:00' }), now)).toBe('修改于 2 小时前');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-21T23:10:00' }), now)).toBe('修改于 昨天');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-20T09:10:00' }), now)).toBe('修改于 2 天前');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-16T09:10:00' }), now)).toBe('修改于 6 天前');
    expect(customizedNote(view({ customized: true, updatedAt: '2026-10-15T09:10:00' }), now)).toBe('修改于 10月15日');
    expect(customizedNote(view({ customized: true, updatedAt: '2025-12-31T09:10:00' }), now)).toBe(
      '修改于 2025年12月31日',
    );
  });

  it('提示词和模板的页面：说的是多久前时，括号里写出那一刻；说的是哪天时，后面接上几点', () => {
    expect(changedAt('2026-10-22T09:10:00', now)).toEqual({ when: '50 分钟前', moment: '今天 09:10' });
    expect(changedAt('2026-10-21T23:10:00', now)).toEqual({ when: '昨天', moment: '昨天 23:10' });
    expect(changedAt('2026-10-20T16:02:00', now)).toEqual({ when: '2 天前', moment: '10月20日 16:02' });
    expect(changedAt('2026-10-15T16:02:00', now)).toEqual({ when: '10月15日 16:02' });
    expect(changedAt('2025-12-31T23:59:00', now)).toEqual({ when: '2025年12月31日 23:59' });
  });
});

describe('列表页的分组 groupPrompts', () => {
  const view = (key: string): PromptView => ({
    key,
    title: key,
    purpose: '',
    content: 'x',
    defaultContent: 'x',
    customized: false,
    updatedAt: null,
    variables: [],
  });
  /** The prompts in the server's order (DEFAULTS in apps/server/src/domain/prompts.ts). */
  const SERVER_ORDER = [
    'planning',
    'design',
    'execute',
    'merge',
    'rebase',
    'session_note',
    'rework',
    'reporter',
    'review',
    'verification',
  ];
  const GROUPED = [
    ['初始会话', ['planning', 'design']],
    ['后续会话', ['execute', 'review', 'verification', 'merge']],
    ['worktree', ['rebase']],
    ['新建会话', ['rework']],
    ['每条会话都带', ['session_note']],
    ['Reporter', ['reporter']],
  ];
  const shape = (keys: string[]) =>
    groupPrompts(keys.map(view)).map((group) => [group.title, group.prompts.map((prompt) => prompt.key)]);

  it('十个已知的提示词按用途分进六组，组和组内都按表的顺序，不按 Server 的顺序', () => {
    expect(shape(SERVER_ORDER)).toEqual(GROUPED);
    expect(shape([...SERVER_ORDER].reverse())).toEqual(GROUPED);
  });

  it('表里的每个提示词只在一组里出现', () => {
    const keys = PROMPT_GROUPS.flatMap((group) => group.keys);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([...SERVER_ORDER].sort());
  });

  it('Server 多出不认识的提示词：放进最后的「其他」组，按 Server 的顺序，不会丢', () => {
    expect(shape([...SERVER_ORDER.slice(0, 4), 'zeta', ...SERVER_ORDER.slice(4), 'alpha'])).toEqual([
      ...GROUPED,
      ['其他', ['zeta', 'alpha']],
    ]);
  });

  it('少一个提示词：那一组只少这一行', () => {
    expect(shape(SERVER_ORDER.filter((key) => key !== 'verification'))[1]).toEqual([
      '后续会话',
      ['execute', 'review', 'merge'],
    ]);
  });

  it('一组一个都没有：整组不出现；都没有就是空的', () => {
    expect(shape(SERVER_ORDER.filter((key) => key !== 'rework')).map(([title]) => title)).toEqual([
      '初始会话',
      '后续会话',
      'worktree',
      '每条会话都带',
      'Reporter',
    ]);
    expect(shape(['zeta'])).toEqual([['其他', ['zeta']]]);
    expect(groupPrompts([])).toEqual([]);
  });
});

describe('列表页上的说法', () => {
  it('后续会话的默认 Agent：执行没选是最新的 Opus，其余没选是与执行相同；选了和 AgentPicker 同一种写法 Agent · 模型 · effort', () => {
    expect(followUpDefaultText(null, 'execute')).toBe('最新的 Opus');
    expect(followUpDefaultText(null, 'review')).toBe('与执行相同');
    expect(followUpDefaultText({ agent: 'claude', model: 'claude-opus-5-5', effort: 'high' }, 'review')).toBe(
      'Claude 订阅 · claude-opus-5-5 · high',
    );
    expect(followUpDefaultText({ agent: 'codex', model: 'gpt-5.5-codex', effort: null }, 'verification')).toBe(
      'Codex · gpt-5.5-codex · 默认',
    );
    expect(followUpDefaultText({ agent: 'codex', model: 'gpt-5.5-codex' }, 'merge')).toBe(
      'Codex · gpt-5.5-codex · 默认',
    );
  });

  it('会话模板的正文只露出第一行有字的', () => {
    expect(firstLine('\n  \n给 {{issueTitle}} 补测试。\r\n跑完再汇报。')).toBe('给 {{issueTitle}} 补测试。');
    expect(firstLine('  缩进的第一行\n第二行')).toBe('  缩进的第一行');
    expect(firstLine('   \n')).toBe('');
  });
});

describe('缓存 sync.storePrompt', () => {
  const view = (key: string, content: string) =>
    ({
      key,
      title: key,
      purpose: '',
      content,
      defaultContent: 'default',
      customized: content !== 'default',
      updatedAt: null,
      variables: [],
    }) as PromptView;
  const setup = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sync = new ServerSync(queryClient, { listItems: vi.fn() });
    return { queryClient, sync };
  };

  it('保存、恢复默认的响应替换列表里同一个 key 的那一项，其余不动', () => {
    const { queryClient, sync } = setup();
    queryClient.setQueryData(queryKeys.prompts, [view('merge', 'default'), view('side', 'default')]);
    sync.storePrompt(view('merge', 'mine'));
    expect(queryClient.getQueryData(queryKeys.prompts)).toEqual([view('merge', 'mine'), view('side', 'default')]);
  });

  it('还没读过列表时不凭一项拼出列表', () => {
    const { queryClient, sync } = setup();
    sync.storePrompt(view('merge', 'mine'));
    expect(queryClient.getQueryData(queryKeys.prompts)).toBeUndefined();
  });
});

describe('缓存 sync 的会话模板', () => {
  const template = (id: string, changes: Partial<SessionTemplate> = {}): SessionTemplate => ({
    id,
    builtin: ['rework', 'verification', 'review'].includes(id),
    title: id === 'rework' ? '返工' : id,
    sessionName: id === 'rework' ? 'rework' : 'tests',
    content: `${id} 的正文`,
    variables: [],
    updatedAt: null,
    ...changes,
  });
  const setup = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sync = new ServerSync(queryClient, { listItems: vi.fn() });
    return { queryClient, sync };
  };
  const held = (queryClient: QueryClient) => queryClient.getQueryData<SessionTemplate[]>(queryKeys.sessionTemplates);

  it('新建的接在最后，修改的替换同一个 id 的那一项', () => {
    const { queryClient, sync } = setup();
    queryClient.setQueryData(queryKeys.sessionTemplates, [template('rework'), template('stp_1')]);
    sync.storeSessionTemplate(template('stp_2'));
    sync.storeSessionTemplate(template('stp_1', { content: '改过' }));
    expect(held(queryClient)).toEqual([template('rework'), template('stp_1', { content: '改过' }), template('stp_2')]);
  });

  it('删掉的从列表里拿掉', () => {
    const { queryClient, sync } = setup();
    queryClient.setQueryData(queryKeys.sessionTemplates, [template('rework'), template('stp_1'), template('stp_2')]);
    sync.dropSessionTemplate('stp_1');
    expect(held(queryClient)).toEqual([template('rework'), template('stp_2')]);
  });

  it('提示词页保存或恢复了返工：内置模板的内容和修改时间跟着变，其余不动', () => {
    const { queryClient, sync } = setup();
    queryClient.setQueryData(queryKeys.sessionTemplates, [template('rework'), template('stp_1')]);
    const rework = (content: string, updatedAt: string | null) =>
      ({
        key: 'rework',
        title: '返工',
        purpose: '',
        content,
        defaultContent: 'default',
        customized: updatedAt !== null,
        updatedAt,
        variables: [],
      }) as PromptView;
    sync.storePrompt(rework('mine', '2026-10-24T08:00:00.000Z'));
    expect(held(queryClient)).toEqual([
      template('rework', { content: 'mine', updatedAt: '2026-10-24T08:00:00.000Z' }),
      template('stp_1'),
    ]);
    sync.storePrompt(rework('default', null));
    expect(held(queryClient)![0]).toEqual(template('rework', { content: 'default', updatedAt: null }));
  });

  it.each(['rework', 'verification', 'review'])('修改 %s 只更新对应内置模板，不污染其他正文', (key) => {
    const { queryClient, sync } = setup();
    const list = ['rework', 'verification', 'review', 'stp_1'].map((id) => template(id));
    queryClient.setQueryData(queryKeys.sessionTemplates, list);
    sync.storePrompt({
      key,
      title: key,
      purpose: '',
      content: '修改过',
      defaultContent: '',
      customized: true,
      updatedAt: '2026-11-08T00:00:00Z',
      variables: [],
    } as PromptView);
    expect(held(queryClient)).toEqual(
      list.map((item) => (item.id === key ? { ...item, content: '修改过', updatedAt: '2026-11-08T00:00:00Z' } : item)),
    );
  });

  it('还没读过模板列表时不凭一项拼出列表', () => {
    const { queryClient, sync } = setup();
    sync.storeSessionTemplate(template('stp_1'));
    sync.dropSessionTemplate('stp_1');
    expect(held(queryClient)).toBeUndefined();
  });
});

describe('保存之后影响谁（页面上的说法）', () => {
  it('找总结是 Side Agent 的第一条消息：影响之后的查找；别的提示词影响之后新开的会话', () => {
    expect(promptAudience('reporter')).toEqual({ later: '之后的回报', received: 'Reporter 收到的' });
    for (const key of ['merge', 'session_note', 'rework', 'something_new'])
      expect(promptAudience(key)).toEqual({ later: '之后新开的会话', received: '新开的会话收到的' });
  });

  it('rebase 是 rebase 会话的第一条消息：影响之后开始的 rebase', () => {
    expect(promptAudience('rebase')).toEqual({ later: '之后开始的 rebase', received: 'rebase 会话收到的' });
  });

  it('验证是验证会话的第一条消息：影响之后开始的验证', () => {
    expect(promptAudience('verification')).toEqual({ later: '之后开始的验证', received: '验证会话收到的' });
  });

  it('规划、设计、执行是三种会话的第一条消息：各说用在哪；设计不分带不带设计 skill', () => {
    expect(promptAudience('planning')).toEqual({
      later: '之后关掉 plan mode 的规划会话',
      received: 'plan mode 关闭时，规划会话收到的',
      role: 'plan mode 关闭时规划会话的第一条消息',
    });
    expect(promptAudience('design')).toEqual({
      later: '之后的设计会话',
      received: '设计会话收到的',
      role: '设计会话的第一条消息，也是新建会话「设计」模板的草稿',
    });
    expect(promptAudience('execute')).toEqual({
      later: '之后执行 plan 的会话',
      received: '执行 plan 的会话收到的',
      role: '执行 plan 的会话的第一条消息',
    });
  });

  it('Code Review 是 Code Review 会话的第一条消息：影响之后开始的 Code Review；后面接中文时空一格', () => {
    expect(promptAudience('review')).toEqual({ later: '之后开始的 Code Review', received: 'Code Review 会话收到的' });
    expect(`${spaced(promptAudience('review').later)}才会用它`).toBe('之后开始的 Code Review 才会用它');
    expect(`${spaced(promptAudience('verification').later)}才会用它`).toBe('之后开始的验证才会用它');
  });
});
