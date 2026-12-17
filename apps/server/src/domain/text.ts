// The one rule for text the user must fill in (titles, descriptions, acceptance criteria, messages,
// project names): it has to hold at least one character that is not whitespace. It is isBlank of
// @vibench/prompts, which needs it too; the server's code takes it from here. The rule only judges:
// text that passes is kept and sent exactly as written, never trimmed.
export { isBlank } from '@vibench/prompts';
