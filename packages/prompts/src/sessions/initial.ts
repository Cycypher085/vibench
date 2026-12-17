import { type Delivered, composePrompt } from '../blocks/attachments.ts';
import { designPageFormat } from '../blocks/design-page.ts';
import { type TemplateFacts, templateValues } from '../blocks/facts.ts';
import { DESIGN_PROMPT_DEFAULT } from '../defaults/design.ts';
import { PLANNING_PROMPT_DEFAULT } from '../defaults/planning.ts';
import { renderPrompt } from '../render.ts';
import type { Message } from './message.ts';

// The first message of an issue's first session (kb/docs/agent-messages.md「初始会话与执行提示词」).
// The description first gets the attachments' paths in place of their placeholders (blocks/attachments.ts);
// then a planning session without plan mode is sent the planning prompt and every design session the
// design prompt, each with that description in {{issueDescription}}; the others are sent the description
// itself. The real start and the new-issue preview both come here.

export interface InitialInput {
  kind: 'initial';
  initialKind: 'planning' | 'design' | 'default';
  /** Only a planning session can start in plan mode; it is then sent the description. */
  planMode: boolean;
  /** The issue, its description as written, and the rest the planning and design prompts are filled in with. */
  facts: TemplateFacts;
  /** The issue's attachments as delivered to the session's device; a preview has none. */
  attachments?: Delivered[];
  /** A design session carries the design skills (the server's designSkillsOn): the design prompt's {{pageFormat}}. */
  designSkills: boolean;
  /** The user's planning and design prompts where they saved them; the defaults otherwise. */
  templates?: { planning?: string; design?: string };
}

export function composeInitial(input: InitialInput): Message {
  const { text: description, images } = composePrompt({ description: input.facts.issue.description, attachments: input.attachments });
  const values = { ...templateValues(input.facts), issueDescription: description };
  if (input.initialKind === 'planning' && !input.planMode)
    return { text: renderPrompt(input.templates?.planning ?? PLANNING_PROMPT_DEFAULT, values), images, origin: 'planning' };
  if (input.initialKind === 'design') {
    const design = { ...values, pageFormat: designPageFormat(input.designSkills) };
    return { text: renderPrompt(input.templates?.design ?? DESIGN_PROMPT_DEFAULT, design), images, origin: 'design' };
  }
  return { text: description, images, origin: null };
}
