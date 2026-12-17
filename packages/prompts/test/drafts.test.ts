import { describe, expect, it } from '@vibench/test-kit';
import { DESIGN_PAGE_FORMAT_SKILL, DESIGN_PAGE_FORMAT_SPEC } from '../src/blocks/design-page.ts';
import type { TemplateFacts } from '../src/blocks/facts.ts';
import { PLANNING_PROMPT_DEFAULT } from '../src/defaults/planning.ts';
import { REWORK_PROMPT_DEFAULT } from '../src/defaults/rework.ts';
import { composeDraft, composeLaunch } from '../src/index.ts';
import { renderPrompt } from '../src/render.ts';

// Drafts of a session the user adds: each template filled in for the issue; the description as
// written (placeholders stay), and the design draft both ways.

const FACTS: TemplateFacts = {
  issue: { id: 'iss_1', number: 7, title: '登录', description: '看 ![[shot.png]]', extraRequirements: null },
  planVersion: 2,
  main: { name: 'execution', title: 'E', prompt: '', transcriptPath: '/t.jsonl', cwd: '/w' },
  projectPath: '/p',
  lastVerificationReport: '没通过',
  reworkNumber: 3,
};
const ALL = '{{issueId}}|{{issueNumber}}|{{issueTitle}}|{{issueDescription}}|{{extraRequirements}}|{{planVersion}}|{{mainSessionName}}|{{mainSessionTitle}}|{{mainTranscript}}|{{workdir}}|{{projectPath}}|{{lastVerificationReport}}|{{reworkNumber}}';

describe('会话模板的草稿', () => {
  it('规划、返工用各自的提示词，自建模板用它自己的内容，都按 Issue 填会话模板的变量', () => {
    expect(composeDraft({ kind: 'planning', facts: FACTS }).text).toBe(renderPrompt(PLANNING_PROMPT_DEFAULT, { issueDescription: '看 ![[shot.png]]', extraRequirements: null }));
    expect(composeDraft({ kind: 'rework', facts: FACTS }).text).toBe(renderPrompt(REWORK_PROMPT_DEFAULT, {
      issueId: 'iss_1', issueTitle: '登录', mainSessionName: 'execution', mainSessionTitle: 'E', mainTranscript: '/t.jsonl', planVersion: 'version 2', workdir: '/w', extraRequirements: null, lastVerificationReport: '没通过', reworkNumber: '3',
    }));
    expect(composeDraft({ kind: 'own', facts: FACTS, template: ALL }).text).toBe('iss_1|7|登录|看 ![[shot.png]]||version 2|execution|E|/t.jsonl|/w|/p|没通过|3');
    expect(composeDraft({ kind: 'rework', facts: FACTS, template: ALL }).text).toBe(composeDraft({ kind: 'own', facts: FACTS, template: ALL }).text);
  });

  it('返工：写明这是第几次返工，先复现再改，第三次起先回看前几次，报告写怎么复现的', () => {
    const text = composeDraft({ kind: 'rework', facts: FACTS }).text;
    expect(text).toContain('This is rework #3 of the issue.');
    expect(text).toContain('Reproduce each problem and find its cause before you change anything');
    expect(text).toContain('From the third rework on, first write down what each earlier rework changed');
    expect(text).toContain('how you reproduced each problem');
    expect(composeDraft({ kind: 'rework', facts: { ...FACTS, reworkNumber: 1 } }).text).toContain('This is rework #1 of the issue.');
  });

  it('设计：带 skill 和不带两份，按开关选一份', () => {
    const template = '{{pageFormat}}|{{issueTitle}}';
    const skills = `${DESIGN_PAGE_FORMAT_SKILL}|登录`;
    const plain = `${DESIGN_PAGE_FORMAT_SPEC}|登录`;
    expect(composeDraft({ kind: 'design', facts: FACTS, skills: true, template })).toMatchObject({ text: skills, designTexts: { skills, plain } });
    expect(composeDraft({ kind: 'design', facts: FACTS, skills: false, template })).toMatchObject({ text: plain, designTexts: { skills, plain } });
  });

  it('Code Review、验证：和自动开的会话的首条消息相同', () => {
    const issue = FACTS.issue;
    const requester = { ...FACTS.main!, report: null, summaryPath: null, index: 2, cli: null };
    const review = { kind: 'review' as const, issue, baseCommit: 'abc', number: 1, requester };
    const verification = { kind: 'verification' as const, issue, planVersion: null, number: 3, reviewReport: null, requester };
    expect(composeDraft(review).text).toBe(composeLaunch({ message: review }).text);
    expect(composeDraft(verification).text).toBe(composeLaunch({ message: verification }).text);
  });
});
