/**
 * The one rule for text the user must fill in (titles, descriptions, acceptance criteria, messages,
 * project names): it has to hold at least one character that is not whitespace. Zero-width
 * characters are not whitespace here, on purpose.
 *
 * The rule only judges. Text that passes is kept and sent exactly as written, never trimmed.
 */
export function isBlank(text: string): boolean {
  return !/\S/.test(text);
}
