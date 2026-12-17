const CONTENT_LIMIT = 64 * 1024;

const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

export function contentPreview(content: Record<string, unknown>): Record<string, unknown> | undefined {
  if (jsonBytes(content) <= CONTENT_LIMIT) return;
  return clipObject(content, CONTENT_LIMIT);
}

function clipObject(value: Record<string, unknown>, limit: number): Record<string, unknown> {
  let left = limit - 2;
  const fields: { key: string; child: unknown; size: number }[] = [];
  const kept: [string, unknown][] = [];
  for (const [key, child] of Object.entries(value)) {
    const minimum = jsonBytes(key) + 2 + 4; // Colon, comma and room for a minimal JSON value.
    if (minimum > left) continue;
    left -= minimum;
    fields.push({ key, child, size: jsonBytes(child) });
  }
  // Keep fields such as the action's name intact, then share the remaining budget among longer fields.
  fields.sort((a, b) => a.size - b.size);
  for (const [index, { key, child, size }] of fields.entries()) {
    const budget = 4 + Math.floor(left / (fields.length - index));
    const preview = size <= budget ? child : clipValue(child, budget);
    kept.push([key, preview]);
    left += 4 - (size <= budget ? size : jsonBytes(preview));
  }
  return Object.fromEntries(kept);
}

function clipValue(value: unknown, limit: number): unknown {
  if (jsonBytes(value) <= limit) return value;
  if (typeof value === 'string') return clipText(value, limit);
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    let left = limit - 2;
    for (const child of value) {
      const size = jsonBytes(child) + 1;
      if (size > left) {
        if (left >= 5) items.push(clipValue(child, left - 1));
        break;
      }
      items.push(child);
      left -= size;
    }
    return items;
  }
  if (value !== null && typeof value === 'object') return clipObject(value as Record<string, unknown>, limit);
  return null;
}

function clipText(text: string, limit: number): string {
  let low = 0;
  let high = Math.min(text.length, limit);
  const prefix = (end: number) => {
    const before = text.charCodeAt(end - 1);
    const after = text.charCodeAt(end);
    const splitsPair = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
    return text.slice(0, splitsPair ? end - 1 : end);
  };
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (jsonBytes(prefix(middle)) <= limit) low = middle;
    else high = middle - 1;
  }
  return prefix(low);
}
