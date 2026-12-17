import type { ApiClient } from '@/lib/api/client.ts';
import type { SaveSessionTemplateInput, SessionTemplate } from '@/lib/api/types.ts';
import { followUpSelection } from './submissions.ts';
import { verificationInput, reviewInput } from './prompts.ts';
import { isBlank } from '@/lib/forms.ts';
import { REWORK_SESSION_NAME, TEMPLATE_VARIABLES, composeDraft } from '@vibench/prompts';
import { designSkillsOn } from './claude-runtime.ts';
import { checkPrompt, promptView, templateFacts } from './prompts.ts';
import { apiError, notFound, type Stage } from './stage.ts';
import type { HeldTemplate } from './world.ts';

// Session templates (kb/docs/server-api.md「会话模板」, S3's SessionTemplateService): drafts of the
// first message of a new session. Built-in planning, design, rework, verification and review follow their
// corresponding prompts and cannot be deleted or updated here (409 template_builtin). User templates
// live in world.sessionTemplates; all titles, including the built-ins, must be unique. The 规划
// and 设计 templates open a planning or a design session on the issue's initial session's
// configuration; the 设计 one renders both drafts, with the design skills and without.

const BUILTIN_IDS = ['planning', 'design', 'rework', 'verification', 'review'];

export function sessionTemplateCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'listSessionTemplates'
  | 'createSessionTemplate'
  | 'updateSessionTemplate'
  | 'deleteSessionTemplate'
  | 'renderSessionTemplate'
> {
  return {
    listSessionTemplates: () =>
      stage.answer('listSessionTemplates', () => [
        ...BUILTIN_IDS.map((id) => builtin(stage, id)),
        ...own(stage).map(toTemplate),
      ]),
    createSessionTemplate: (input) => {
      stage.templateWrites.push({ call: 'create', input: structuredClone(input) });
      return stage.answer('createSessionTemplate', () => {
        check(stage, input);
        // The server's ids are stp_ and a ULID: 26 of Crockford's base 32, which digits alone are.
        const held: HeldTemplate = {
          id: `stp_${String(stage.newId()).padStart(26, '0')}`,
          ...input,
          updatedAt: stage.now(),
        };
        own(stage).push(held);
        return toTemplate(held);
      });
    },
    updateSessionTemplate: (id, input) => {
      stage.templateWrites.push({ call: 'update', id, input: structuredClone(input) });
      return stage.answer('updateSessionTemplate', () => {
        fields(input);
        if (BUILTIN_IDS.includes(id))
          throw refusedBuiltin(
            `内置的「${builtin(stage, id).title}」模板在提示词页的「${builtin(stage, id).title}」里修改`,
          );
        const held = requireOwn(stage, id);
        check(stage, input, id);
        Object.assign(held, input, { updatedAt: stage.now() });
        return toTemplate(held);
      });
    },
    deleteSessionTemplate: (id) => {
      stage.templateWrites.push({ call: 'delete', id });
      return stage.answer('deleteSessionTemplate', () => {
        if (BUILTIN_IDS.includes(id)) throw refusedBuiltin(`内置的「${builtin(stage, id).title}」模板不能删除`);
        requireOwn(stage, id);
        stage.world.sessionTemplates = own(stage).filter((held) => held.id !== id);
        return undefined;
      });
    },
    renderSessionTemplate: (issueId, id) => {
      return stage.answer('renderSessionTemplate', () => {
        const issue = stage.issue(issueId);
        const template = BUILTIN_IDS.includes(id) ? builtin(stage, id) : toTemplate(requireOwn(stage, id));
        const { variables } = template;
        if (id === 'planning') {
          const draft = composeDraft({
            kind: 'planning',
            facts: templateFacts(stage, issue),
            template: template.content,
          });
          return {
            name: 'planning',
            text: draft.text,
            segments: draft.segments,
            variables,
            purpose: 'planning',
            planMode: true,
            selection: { agent: issue.run.agent, model: issue.run.model, effort: issue.run.effort },
          };
        }
        if (id === 'design') {
          const draft = composeDraft({
            kind: 'design',
            facts: templateFacts(stage, issue),
            skills: designSkillsOn(issue.run.agent, issue.run.designSkills),
            template: template.content,
          });
          return {
            name: 'design',
            text: draft.text,
            segments: draft.segments,
            variables,
            purpose: 'design',
            planMode: false,
            designSkills: issue.run.designSkills,
            designTexts: draft.designTexts!,
            designSegments: draft.designSegments!,
            selection: { agent: issue.run.agent, model: issue.run.model, effort: issue.run.effort },
          };
        }
        if (id === 'verification' || id === 'review') {
          if (!issue.run.session)
            throw apiError({ status: 409, code: 'nothing_to_check', message: 'Issue 还没有会话，没有可以验证的工作' });
          // As if the main session asked now.
          const asked =
            id === 'verification'
              ? verificationInput(stage, issue, issue.run.session)
              : reviewInput(stage, issue, issue.run.session);
          const draft = composeDraft({ ...asked, template: template.content });
          return {
            name: template.sessionName,
            text: draft.text,
            segments: draft.segments,
            variables,
            kind: id,
            title: id === 'verification' ? '按需求和 plan 验证' : 'Code Review',
            selection: followUpSelection(stage, issue, id),
          };
        }
        const facts = templateFacts(stage, issue);
        const draft =
          id === 'rework'
            ? composeDraft({ kind: 'rework', facts, template: template.content })
            : composeDraft({ kind: 'own', facts, template: template.content });
        return { name: template.sessionName, text: draft.text, segments: draft.segments, variables };
      });
    },
  };
}

function own(stage: Stage): HeldTemplate[] {
  return (stage.world.sessionTemplates ??= []);
}

/**
 * The base a template's sessions are named from when the user leaves the name out (the server's
 * templateBase): a built-in template's sessionName, the user's own template's; 空白's (manual) for 空白
 * and for a template since deleted.
 */
export function templateBase(stage: Stage, templateId: string): string {
  if (BUILTIN_IDS.includes(templateId)) return builtin(stage, templateId).sessionName;
  return own(stage).find((held) => held.id === templateId)?.sessionName ?? 'manual';
}

/** The corresponding prompt as a template, including any saved customization. */
function builtin(stage: Stage, id: string): SessionTemplate {
  const prompt = promptView(stage, id);
  return {
    id,
    builtin: true,
    title: prompt.title,
    sessionName: id === 'rework' ? REWORK_SESSION_NAME : id,
    content: prompt.content,
    variables: prompt.variables,
    updatedAt: prompt.updatedAt,
  };
}

function toTemplate(held: HeldTemplate): SessionTemplate {
  return { ...held, builtin: false, variables: TEMPLATE_VARIABLES };
}

function requireOwn(stage: Stage, id: string): HeldTemplate {
  const held = own(stage).find((template) => template.id === id);
  if (!held) throw notFound();
  return held;
}

/**
 * What the server checks before it saves, in its order: the fields as its request schema does (400,
 * in zod's words), the content like a prompt's (400), then the title among the user's templates (409).
 */
function check(stage: Stage, input: SaveSessionTemplateInput, self?: string): void {
  fields(input);
  checkPrompt(input.content, TEMPLATE_VARIABLES);
  const taken =
    BUILTIN_IDS.some((id) => input.title === builtin(stage, id).title) ||
    own(stage).some((held) => held.id !== self && held.title === input.title);
  if (taken)
    throw apiError({
      status: 409,
      code: 'template_title_taken',
      message: `已经有叫「${input.title}」的模板了，换一个名字`,
    });
}

/** The request schema's checks of the title and the default session name, its message as zod prettifies it. */
function fields(input: SaveSessionTemplateInput): void {
  const problems = [
    lineProblem('模板名', input.title, 100, 'title'),
    lineProblem('默认的会话 name', input.sessionName, 24, 'sessionName'),
  ].filter((problem) => problem !== undefined);
  if (problems.length) throw apiError({ status: 400, code: 'invalid_request', message: problems.join('\n') });
}

/** One line, at most `max` characters as they are seen, not blank: the server's filled, oneLine and atMost. */
export function lineProblem(label: string, text: string, max: number, path: string): string | undefined {
  const say = (message: string) => `✖ ${message}\n  → at ${path}`;
  if (isBlank(text)) return say(`${label}不能为空或只有空白`);
  if (/[\r\n\u2028\u2029]/.test(text)) return say(`${label}只能是一行`);
  if ([...text].length > max) return say(`${label}不能超过 ${max} 个字符`);
  return undefined;
}

function refusedBuiltin(message: string) {
  return apiError({ status: 409, code: 'template_builtin', message });
}
