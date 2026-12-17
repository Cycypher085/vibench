import { describe, expect, it } from '@vibench/test-kit';
import { DESIGN_PAGE_FORMAT_SKILL, DESIGN_PAGE_FORMAT_SPEC } from '../src/blocks/design-page.ts';
import type { TemplateFacts } from '../src/blocks/facts.ts';
import { DESIGN_PROMPT_DEFAULT } from '../src/defaults/design.ts';
import { PLANNING_PROMPT_DEFAULT } from '../src/defaults/planning.ts';
import { type InitialInput, composeLaunch } from '../src/index.ts';
import { renderPrompt } from '../src/render.ts';

// The first message of an issue's first session: which prompt it is rendered from, by kind, plan mode
// and the design skills, with the attachments' paths in the description.

const DESCRIPTION = '  看 ![[shot.png]] 和 ![[notes.txt]]，![[gone.png]] 不在\n';
const FACTS: TemplateFacts = {
  issue: { id: 'iss_1', number: 7, title: '登录', description: DESCRIPTION, extraRequirements: '返回 401' },
  planVersion: null,
  main: null,
  projectPath: '/p',
  lastVerificationReport: null,
  reworkNumber: 1,
};
const SHOT = { itemId: 'a', name: 'shot.png', mime: 'image/png', size: 1, path: '/d/shot.png', native: true };
const NOTES = { itemId: 'b', name: 'notes.txt', mime: 'text/plain', size: 1, path: '/d/notes.txt', native: false };
const EXTRA = { itemId: 'c', name: 'extra.png', mime: 'image/png', size: 1, path: '/d/extra.png', native: true };
const WITH_PATHS =
  '  看 [Image #1: /d/shot.png] 和 [File: /d/notes.txt]，![[gone.png]] 不在\n\n\nAttachments not referenced above:\n[Image #2: /d/extra.png]';
const IMAGES = [{ path: '/d/shot.png', mime: 'image/png' }, { path: '/d/extra.png', mime: 'image/png' }];

const initial = (input: Partial<InitialInput>) =>
  composeLaunch({ message: { kind: 'initial', initialKind: 'default', planMode: false, facts: FACTS, designSkills: false, ...input } });
const values = (description: string) => ({
  issueId: 'iss_1', issueNumber: '7', issueTitle: '登录', issueDescription: description, extraRequirements: '返回 401', projectPath: '/p',
});

describe('三种初始会话发什么', () => {
  it.each([
    ['默认', { initialKind: 'default' as const }],
    ['规划，开 plan mode', { initialKind: 'planning' as const, planMode: true }],
  ])('%s：描述原文，换好附件的路径，没有 origin', (_name, input) => {
    expect(initial({ ...input, attachments: [SHOT, NOTES, EXTRA] })).toMatchObject({ text: WITH_PATHS, images: IMAGES, origin: null });
    expect(initial(input)).toMatchObject({ text: DESCRIPTION, images: [], origin: null });
  });

  it('规划，关 plan mode：规划提示词，描述先换好路径再代入，带额外要求，origin planning', () => {
    const launch = initial({ initialKind: 'planning', planMode: false, attachments: [SHOT, NOTES, EXTRA] });
    expect(launch).toMatchObject({ text: renderPrompt(PLANNING_PROMPT_DEFAULT, values(WITH_PATHS)), images: IMAGES, origin: 'planning' });
    expect(launch.text).toContain('返回 401');
  });

  it.each([
    [true, DESIGN_PAGE_FORMAT_SKILL],
    [false, DESIGN_PAGE_FORMAT_SPEC],
  ])('设计（designSkills=%s）：设计提示词，页面怎么写看设计 skill，plan mode 不影响，origin design', (designSkills, pageFormat) => {
    for (const planMode of [false, true]) {
      const launch = initial({ initialKind: 'design', planMode, designSkills, attachments: [SHOT, NOTES, EXTRA] });
      expect(launch).toMatchObject({ text: renderPrompt(DESIGN_PROMPT_DEFAULT, { ...values(WITH_PATHS), pageFormat }), images: IMAGES, origin: 'design' });
    }
  });

  it('设计 skill 只影响设计会话', () => {
    expect(initial({ initialKind: 'planning', designSkills: true }).text).toBe(initial({ initialKind: 'planning', designSkills: false }).text);
    expect(initial({ designSkills: true }).text).toBe(DESCRIPTION);
  });
});

describe('账号保存的提示词', () => {
  it('规划、设计各用自己的那段，默认会话不用', () => {
    const templates = { planning: 'P {{issueDescription}} #{{issueNumber}}', design: 'D {{issueDescription}} {{pageFormat}}' };
    expect(initial({ initialKind: 'planning', templates }).text).toBe(`P ${DESCRIPTION} #7`);
    expect(initial({ initialKind: 'design', designSkills: true, templates }).text).toBe(`D ${DESCRIPTION} ${DESIGN_PAGE_FORMAT_SKILL}`);
    expect(initial({ initialKind: 'default', templates }).text).toBe(DESCRIPTION);
  });

  it('设计提示词里没有 {{pageFormat}} 时什么都不代入', () => {
    expect(initial({ initialKind: 'design', designSkills: false, templates: { design: '{{issueDescription}}' } }).text).toBe(DESCRIPTION);
  });

  it('值里的 {{…}} 不再渲染', () => {
    const facts = { ...FACTS, issue: { ...FACTS.issue, description: '{{issueTitle}}' } };
    expect(initial({ initialKind: 'planning', facts, templates: { planning: '{{issueDescription}}' } }).text).toBe('{{issueTitle}}');
  });
});

describe('会话模板的变量', () => {
  it('主会话没有 title 时取第一条消息的第一行；没有的值是空的', () => {
    const facts: TemplateFacts = {
      issue: { id: '', number: null, title: '', description: 'd', extraRequirements: null },
      planVersion: 2,
      main: { name: 'planning', title: null, prompt: '\n  第一行  \n第二行', transcriptPath: null, cwd: '/w' },
      projectPath: null,
      lastVerificationReport: null,
      reworkNumber: 1,
    };
    const template = '{{issueId}}|{{issueNumber}}|{{extraRequirements}}|{{planVersion}}|{{mainSessionName}}|{{mainSessionTitle}}|{{mainTranscript}}|{{workdir}}|{{projectPath}}|{{lastVerificationReport}}';
    expect(initial({ initialKind: 'planning', facts, templates: { planning: template } }).text).toBe('|||version 2|planning|第一行||/w||');
  });
});

it('初始规划会话的逐字快照', async () => {
  const message = initial({ initialKind: 'planning', attachments: [SHOT, NOTES] }).text;
  await expect(message).toMatchFileSnapshot('messages/initial.txt');
});
