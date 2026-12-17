import { describe, expect, it } from '@vibench/test-kit';
import type { PromptSegment } from '@vibench/http';
import type { IssueFacts, TemplateFacts } from '../src/blocks/facts.ts';
import { composeDraft, composeLaunch, renderPrompt, renderSegments } from '../src/index.ts';

// A rendered prompt in pieces (kb/docs/server-api.md「提示词」): the template's own text and what each
// variable was filled in with, joined back exactly into the text. The editor in the merge, rebase and
// new-session dialogs shows the pieces apart; the text sent is the joined one unless the user edits it.

const join = (segments: PromptSegment[]) =>
  segments.map((segment) => ('text' in segment ? segment.text : segment.value)).join('');

describe('renderSegments', () => {
  it('模板文字和变量的值分开；拼回去就是 renderPrompt 的结果', () => {
    const template = 'merge {{branch}} into {{ target }}.\n';
    const values = { branch: 'vibench/7', target: 'main' };
    expect(renderSegments(template, values)).toEqual([
      { text: 'merge ' },
      { variable: 'branch', value: 'vibench/7' },
      { text: ' into ' },
      { variable: 'target', value: 'main' },
      { text: '.\n' },
    ]);
    expect(join(renderSegments(template, values))).toBe(renderPrompt(template, values));
  });

  it('值里的 {{…}} 属于值，不再代入', () => {
    expect(renderSegments('[{{a}}]', { a: '{{b}}', b: 'x' })).toEqual([
      { text: '[' },
      { variable: 'a', value: '{{b}}' },
      { text: ']' },
    ]);
  });

  it('没有值的名字照原样留作文字，和前后的文字合成一段；null 是空的值', () => {
    expect(renderSegments('a {{unknown}} b {{none}}', { none: null })).toEqual([
      { text: 'a {{unknown}} b ' },
      { variable: 'none', value: '' },
    ]);
  });

  it('相邻的两个变量各是一段，没有空的文字段', () => {
    expect(renderSegments('{{a}}{{b}}', { a: '1', b: '2' })).toEqual([
      { variable: 'a', value: '1' },
      { variable: 'b', value: '2' },
    ]);
    expect(renderSegments('', {})).toEqual([]);
  });
});

const ISSUE: IssueFacts = { id: 'iss_1', number: 7, title: '登录', description: '描述', extraRequirements: null };
const MERGE = {
  kind: 'merge' as const,
  issue: ISSUE,
  worktree: { path: '/wt/7', branch: 'vibench/7', target: 'main' },
  projectPath: '/p',
  previousTranscript: null,
};

describe('合并、Rebase：段和用户改过的全文', () => {
  for (const kind of ['merge', 'rebase'] as const) {
    it(`${kind}：没改时带段，段拼起来就是发出的全文，没有 edited`, () => {
      const launch = composeLaunch({ message: { ...MERGE, kind } });
      expect(launch.segments).toBeDefined();
      expect(join(launch.segments!)).toBe(launch.text);
      expect(launch.segments).toContainEqual({ variable: 'target', value: 'main' });
      expect(launch.edited).toBeUndefined();
    });

    it(`${kind}：改过的全文原样发出，首尾空白和 {{…}} 都不动；origin 照旧，不带段`, () => {
      const edit = '  只跑单元测试 {{target}}\n';
      const launch = composeLaunch({ message: { ...MERGE, kind, edit } });
      expect(launch).toMatchObject({ text: edit, origin: kind, edited: true });
      expect(launch.segments).toBeUndefined();
    });

    it(`${kind}：改回和渲染结果一样时 edited 为假`, () => {
      const rendered = composeLaunch({ message: { ...MERGE, kind } }).text;
      expect(composeLaunch({ message: { ...MERGE, kind, edit: rendered } }).edited).toBe(false);
    });
  }
});

const FACTS: TemplateFacts = {
  issue: { ...ISSUE, extraRequirements: '返回 401' },
  planVersion: 2,
  main: { name: 'execution', title: 'E', prompt: '', transcriptPath: '/t.jsonl', cwd: '/w' },
  projectPath: '/p',
  lastVerificationReport: '第一行\n第二行',
  reworkNumber: 1,
};

describe('草稿带段', () => {
  it('规划、返工、自建模板、Code Review、验证：段拼起来就是草稿', () => {
    const issue = FACTS.issue;
    const requester = { ...FACTS.main!, report: null, summaryPath: null, index: 2, cli: null };
    const drafts = [
      composeDraft({ kind: 'planning', facts: FACTS }),
      composeDraft({ kind: 'rework', facts: FACTS }),
      composeDraft({ kind: 'own', facts: FACTS, template: '{{issueTitle}} / {{lastVerificationReport}}' }),
      composeDraft({ kind: 'review', issue, baseCommit: 'abc', number: 1, requester }),
      composeDraft({ kind: 'verification', issue, planVersion: null, number: 3, reviewReport: null, requester }),
    ];
    for (const draft of drafts) {
      expect(draft.segments.length).toBeGreaterThan(0);
      expect(join(draft.segments)).toBe(draft.text);
    }
    expect(drafts[2]!.segments).toEqual([
      { variable: 'issueTitle', value: '登录' },
      { text: ' / ' },
      { variable: 'lastVerificationReport', value: '第一行\n第二行' },
    ]);
  });

  it('设计：两份各带段，和两份文字对得上', () => {
    const draft = composeDraft({
      kind: 'design',
      facts: FACTS,
      skills: true,
      template: '{{pageFormat}}|{{issueTitle}}',
    });
    expect(join(draft.designSegments!.skills)).toBe(draft.designTexts!.skills);
    expect(join(draft.designSegments!.plain)).toBe(draft.designTexts!.plain);
    expect(draft.segments).toEqual(draft.designSegments!.skills);
  });
});
