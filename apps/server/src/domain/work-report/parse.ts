export function parseLabels(reply: string, requested: string[]) {
  const wanted = new Set(requested);
  const labels = new Map<string, { text: string; check: boolean }>();
  for (const line of reply.split(/[\r\n\u2028\u2029]/)) {
    const match = /^\s*(?:[-*+•]|\d+[.)、])?\s*(C|[RT]\d+)([?？])?(?:[:：]\s*|\s+)(.+)$/.exec(line);
    if (!match || !wanted.has(match[1]!)) continue;
    const title = match[3]!.trim();
    const trailingMarker = /[?？]$/.test(title);
    const text = trailingMarker ? title.slice(0, -1).trimEnd() : title;
    if (!text) continue;
    let width = 0;
    for (const char of text) width += /[a-zA-Z]/.test(char) ? 1 : 2;
    labels.set(match[1]!, { text, check: !!match[2] || trailingMarker || width > 48 });
  }
  return { labels, missing: requested.filter((id) => !labels.has(id)) };
}
