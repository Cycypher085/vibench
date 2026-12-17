import { DESIGN_PAGE_FORMAT_SKILL, DESIGN_PAGE_FORMAT_SPEC } from '../blocks/design-page.ts';
import { type TemplateFacts, templateValues } from '../blocks/facts.ts';
import { DESIGN_PROMPT_DEFAULT } from '../defaults/design.ts';
import { PLANNING_PROMPT_DEFAULT } from '../defaults/planning.ts';
import { REWORK_PROMPT_DEFAULT } from '../defaults/rework.ts';
import type { PromptSegment } from '@vibench/http';
import { type PromptValues, joinSegments, renderSegments } from '../render.ts';
import { type VerificationInput, composeVerification } from './verification.ts';
import { type ReviewInput, composeReview } from './review.ts';
import type { Message } from './message.ts';

// Drafts of the first message of a session the user adds (kb/docs/server-api.md「会话模板」): a
// template filled in for the issue as it is now, which the user edits in the new-session form; what
// they leave there is sent as their own (sessions/manual.ts). The built-in ones are the prompts of the
// same name: planning and design (as an initial session's, with the description as written), rework,
// and verification and Code Review with the main session as the requester. The user's own templates
// have the rework prompt's variables. The prompts page previews planning, design and rework this way.

export type DraftInput =
  | { kind: 'planning' | 'rework'; facts: TemplateFacts; template?: string }
  /** The user's own template: its content is the template. */
  | { kind: 'own'; facts: TemplateFacts; template: string }
  /** skills: whether a design session made now would carry the design skills (the server's designSkillsOn). */
  | { kind: 'design'; facts: TemplateFacts; skills: boolean; template?: string }
  | ReviewInput
  | VerificationInput;

export interface Draft {
  text: string;
  /** The text in pieces: the template's own text and what each variable was filled in with. */
  segments: PromptSegment[];
  /** Design only: the draft with the design skills and without, for the form to switch while the user has not edited it. */
  designTexts?: { skills: string; plain: string };
  /** Design only: designTexts in pieces. */
  designSegments?: { skills: PromptSegment[]; plain: PromptSegment[] };
}

export function composeDraft(input: DraftInput): Draft {
  switch (input.kind) {
    case 'planning':
      return draft(input.template ?? PLANNING_PROMPT_DEFAULT, templateValues(input.facts));
    case 'rework':
      return draft(input.template ?? REWORK_PROMPT_DEFAULT, templateValues(input.facts));
    case 'own':
      return draft(input.template, templateValues(input.facts));
    case 'design': {
      const render = (pageFormat: string) =>
        renderSegments(input.template ?? DESIGN_PROMPT_DEFAULT, { ...templateValues(input.facts), pageFormat });
      const designSegments = { skills: render(DESIGN_PAGE_FORMAT_SKILL), plain: render(DESIGN_PAGE_FORMAT_SPEC) };
      const designTexts = { skills: joinSegments(designSegments.skills), plain: joinSegments(designSegments.plain) };
      const chosen = input.skills ? 'skills' : 'plain';
      return { text: designTexts[chosen], segments: designSegments[chosen], designTexts, designSegments };
    }
    case 'review':
      return fromMessage(composeReview(input));
    case 'verification':
      return fromMessage(composeVerification(input));
  }
}

function draft(template: string, values: PromptValues): Draft {
  const segments = renderSegments(template, values);
  return { text: joinSegments(segments), segments };
}

function fromMessage(message: Message): Draft {
  return { text: message.text, segments: message.segments ?? [] };
}
