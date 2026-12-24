// Prompts the user can change: one copy per account, shared by every project. The default text
// lives in the server; a prompt is customized once the user saves their own, and resetting it drops
// theirs. Session templates draft the first message of a new session: the built-in one is the
// rework prompt, the others are the user's own.
// kb/docs/glossary.md lists the prompt keys: a change goes there in the same commit.

import type { ClaudeProvider } from './claude-api.ts';
import type { Open } from './common.ts';
import type { AgentSelection } from './follow-ups.ts';

/**
 * merge: the first message of a merge session. rebase: the first message of a rebase session. session_note: the session note (会话说明) in every
 * new session's system instructions. rework: the built-in session template. summary_locator: the
 * first message of the side agent that looks for where a session wrote its summary. verification: the
 * first message of a verification session.
 */
export type PromptKey =
  | 'planning'
  | 'design'
  | 'execute'
  | 'merge'
  | 'rebase'
  | 'session_note'
  | 'rework'
  | 'reporter'
  | 'review'
  | 'verification';

/** A {{name}} the server fills in when it renders the prompt. */
export interface PromptVariable {
  name: string;
  description: string;
}

/**
 * A piece of a rendered prompt: text of the template as written, or the value a variable was filled
 * in with (an empty string for none). Joined in order, the pieces are the rendered text exactly, so
 * the editor can show what was filled in apart from the template.
 */
export type PromptSegment = { text: string } | { variable: string; value: string };

/**
 * One prompt as the prompts page shows it. PUT /api/prompts/:key and DELETE /api/prompts/:key
 * (back to the default) answer with `{ prompt: PromptView }`.
 */
export interface PromptView {
  key: Open<PromptKey>;
  title: string;
  /** When it is used. */
  purpose: string;
  /** What is used now: the user's own text, or the default. */
  content: string;
  defaultContent: string;
  customized: boolean;
  /** When the user last saved their own; null while it is the default. */
  updatedAt: string | null;
  variables: PromptVariable[];
}

/** GET /api/prompts. */
export interface PromptList {
  prompts: PromptView[];
}

/** PUT /api/prompts/:key. Saved exactly as written; blank content and unknown {{names}} are refused. */
export interface SavePromptInput {
  content: string;
}

/** POST /api/prompts/:key/preview. Without an issue the server fills in sample values. */
export interface PromptPreviewInput {
  content: string;
  issueId?: string;
}

/** The rendered text, exactly as a session would get it. */
export interface PromptPreview {
  text: string;
}

/**
 * What the side agent that looks for a session's summary file runs on, one per account: Claude
 * only, Codex has no read-only side sessions. sonnet, the newest Sonnet the device has (AgentEntry's
 * latest), without an effort until the user saves their own. GET /api/side-agent-settings and PUT /api/side-agent-settings answer with
 * `{ settings: SideAgentSettings }`.
 */
export interface SideAgentSettings {
  agent: 'claude';
  provider?: Open<ClaudeProvider> | null;
  model: string;
  effort: string | null;
}

/** PUT /api/side-agent-settings. */
export interface SaveSideAgentSettingsInput {
  agent: 'claude';
  provider?: ClaudeProvider | null;
  model: string;
  effort?: string | null;
}

/**
 * A template for the first message of a new session. The built-in one (`builtin`, id `rework`) is
 * the rework prompt: its content is changed and reset through /api/prompts/rework and it cannot be
 * deleted; `updatedAt` is null while it is the default. The others (id `stp_…`) are the user's own.
 */
export interface SessionTemplate {
  id: string;
  builtin: boolean;
  /** Unique among the user's templates, the built-in one's included. */
  title: string;
  /** The name a session made from it gets unless the user changes it. */
  sessionName: string;
  content: string;
  variables: PromptVariable[];
  updatedAt: string | null;
}

/** GET /api/session-templates: the built-in one first, then the user's own. */
export interface SessionTemplateList {
  templates: SessionTemplate[];
}

/**
 * POST /api/session-templates and PUT /api/session-templates/:id, which answer with
 * `{ template: SessionTemplate }`. Saved exactly as written; blank content, unknown {{names}} and a
 * title another template has are refused.
 */
export interface SaveSessionTemplateInput {
  title: string;
  sessionName: string;
  content: string;
}

/**
 * POST /api/issues/:issueId/session-templates/:id/render: the template filled in with the issue's
 * values, to start the new-session form with.
 */
export interface RenderedTemplate {
  name: string;
  text: string;
  /** `text` in pieces: the template's own text and what each variable was filled in with. Empty for a draft with nothing in it. */
  segments: PromptSegment[];
  /** The variables the template can have, with what each one is: the editor's hints. */
  variables: PromptVariable[];
  kind?: 'verification' | 'review';
  purpose?: 'planning' | 'design';
  planMode?: boolean;
  title?: string;
  selection?: AgentSelection;
  /** Only the design template: the default of the design skills switch, the issue's setting. */
  designSkills?: boolean;
  /**
   * Only the design template: the draft with the design skills and the draft without, so the form
   * switches between them without asking again. `text` is the one that fits `selection` and `designSkills`.
   */
  designTexts?: { skills: string; plain: string };
  /** Only the design template: `designTexts` in pieces, like `segments`. */
  designSegments?: { skills: PromptSegment[]; plain: PromptSegment[] };
}
