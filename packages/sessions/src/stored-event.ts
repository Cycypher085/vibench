import type { AgentId } from '@vibench/protocol';

type ObjectValue = Record<string, unknown>;

function record(value: unknown): value is ObjectValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Count the encoded bytes without allocating a second copy of a screenshot.
function image(type: unknown, data: string) {
  const size = data.replace(/[\s=]/g, '').length;
  return { type: typeof type === 'string' ? type : 'image', bytes: Math.floor((size * 3) / 4) };
}

function content(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const blocks = value.map((block: unknown) => {
    if (!record(block)) return block;
    const source = block.source;
    if (block.type === 'image' && record(source) && source.type === 'base64' && typeof source.data === 'string')
      return { ...block, source: image(source.media_type, source.data) };
    if (block.type === 'tool_result') {
      const nested = content(block.content);
      if (nested !== block.content) return { ...block, content: nested };
    }
    return block;
  });
  return blocks.some((block, i) => block !== value[i]) ? blocks : value;
}

/** Only native image slots: leave text, tool inputs, file edits and the in-memory event alone. */
export function storedEvent(agent: AgentId, payload: ObjectValue): { payload: ObjectValue; turnId?: string } {
  const message = payload.message;
  if (!record(message)) return { payload };
  const params = message.params;
  if (
    agent === 'codex' &&
    message.method === 'turn/diff/updated' &&
    record(params) &&
    typeof params.diff === 'string' &&
    typeof params.turnId === 'string' &&
    params.turnId
  )
    return { payload, turnId: params.turnId };
  if (agent !== 'claude') return { payload };
  let saved = message;
  const inner = message.message;
  if (record(inner)) {
    const blocks = content(inner.content);
    if (blocks !== inner.content) saved = { ...saved, message: { ...inner, content: blocks } };
  }
  const result = message.tool_use_result;
  if (record(result) && result.type === 'image' && record(result.file) && typeof result.file.base64 === 'string') {
    const { base64, ...rest } = result.file;
    saved = { ...saved, tool_use_result: { ...result, file: { ...rest, ...image(rest.type, base64) } } };
  }
  return { payload: saved === message ? payload : { ...payload, message: saved } };
}
