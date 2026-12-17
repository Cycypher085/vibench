/** Above this many cells the changed part is counted as replaced whole: it would take too long, and nobody counts it. */
const MAX_CELLS = 4_000_000;

/** How many lines a change adds and removes, at the least: what `git diff --minimal --numstat` says. */
export function lineChanges(before: string, after: string): { added: number; removed: number } {
  const a = linesOf(before);
  const b = linesOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const kept = commonLines(a.slice(start, endA), b.slice(start, endB));
  return { added: endB - start - kept, removed: endA - start - kept };
}

/** With their line ends, so that a last line without one differs from the same line with one, as it does to git. */
function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** The length of the longest common subsequence. */
function commonLines(a: string[], b: string[]): number {
  if (a.length * b.length > MAX_CELLS) return 0;
  let previous = new Uint32Array(b.length + 1);
  for (const line of a) {
    const current = new Uint32Array(b.length + 1);
    for (let i = 0; i < b.length; i++)
      current[i + 1] = line === b[i] ? previous[i]! + 1 : Math.max(previous[i + 1]!, current[i]!);
    previous = current;
  }
  return previous[b.length]!;
}
