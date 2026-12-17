import type { PromptSegment, PromptVariable } from '@vibench/http';
import { isBlank } from './text.ts';

// Rendering a prompt (kb/docs/server-api.md "提示词"): its variables are filled in once, and a
// prompt the user saves is checked first. The server, the Storybook fake server and the e2e checks
// all render with these.

/** The values a prompt is rendered with, by variable name. null renders as nothing. */
export type PromptValues = Record<string, string | null>;

/** What a value is when there is none, where a prompt says so instead of leaving it empty. */
export const NONE = 'None.';

/** The heading line of a section of a Status or a brief. */
export const heading = (name: string) => `## ${name}`;

/** {{name}}, with spaces inside the braces allowed. Anything else in braces is plain text. */
const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/**
 * Fills in the variables in one pass: what a value holds, a {{name}} written in an issue's
 * description for instance, stays as it is. Names without a value are left as written.
 */
export function renderPrompt(content: string, values: PromptValues): string {
  return joinSegments(renderSegments(content, values));
}

/**
 * renderPrompt in pieces: the template's own text, and each variable that has a value with what it
 * was filled in with (null as ''). A name without a value stays in the text around it. Joined in
 * order the pieces are renderPrompt's result, which is how renderPrompt is made.
 */
export function renderSegments(content: string, values: PromptValues): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let text = '';
  let at = 0;
  for (const match of content.matchAll(VARIABLE)) {
    const name = match[1]!;
    text += content.slice(at, match.index);
    at = match.index + match[0].length;
    if (!Object.hasOwn(values, name)) {
      text += match[0];
      continue;
    }
    if (text) segments.push({ text });
    text = '';
    segments.push({ variable: name, value: values[name] ?? '' });
  }
  text += content.slice(at);
  if (text) segments.push({ text });
  return segments;
}

/** The text the pieces make. */
export function joinSegments(segments: PromptSegment[]): string {
  return segments.map((segment) => ('text' in segment ? segment.text : segment.value)).join('');
}

/**
 * What saving checks a prompt or a session template for: not blank, and only the given variables,
 * the required ones among them. The problem as the user reads it, or null when there is none; the
 * caller refuses the request with it.
 */
export function checkPrompt(content: string, variables: PromptVariable[], required: string[] = []): string | null {
  if (isBlank(content)) return '提示词不能为空或只有空白';
  const present = new Set([...content.matchAll(VARIABLE)].map(match => match[1]));
  for (const name of required) if (!present.has(name)) return `提示词里必须有 {{${name}}}`;
  const names = new Set(variables.map((variable) => variable.name));
  const unknown = [...new Set([...content.matchAll(VARIABLE)].map((match) => match[1]!))].filter(
    (name) => !names.has(name),
  );
  if (unknown.length)
    return `提示词里有不存在的变量：${unknown.map((name) => `{{${name}}}`).join('、')}`;
  return null;
}
