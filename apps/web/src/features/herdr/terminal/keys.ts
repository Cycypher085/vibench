export const terminalKeys: Record<string, string> = {
  Esc: '\x1b',
  Tab: '\t',
  'Shift+Tab': '\x1b[Z',
  '↑': '\x1b[A',
  '↓': '\x1b[B',
  '←': '\x1b[D',
  '→': '\x1b[C',
  Enter: '\r',
  Backspace: '\x7f',
  'Ctrl+C': '\x03',
  'Ctrl+U': '\x15',
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), String(i + 1)])),
};

export function controlKey(key: string): string {
  return /^[a-z]$/i.test(key) ? String.fromCharCode(key.toLowerCase().charCodeAt(0) - 96) : key;
}

export function pasteText(text: string): string {
  // Codex's unbracketed single-line paste can consume an immediate Enter.
  // Composer text always uses paste framing; keybar/onData bytes stay raw.
  return `\x1b[200~${text}\x1b[201~`;
}

/** Positive lines mean newer output; SGR wheel cell coordinates start at one. */
export function wheelText(lines: number, cell: { column: number; row: number }): string {
  return `\x1b[<${lines < 0 ? 64 : 65};${cell.column + 1};${cell.row + 1}M`.repeat(Math.abs(Math.trunc(lines)));
}
