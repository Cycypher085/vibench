import type { CallReader } from '../interface.ts';
import { fileTraces } from './view.ts';

export const codexCallReader: CallReader = {
  fileTraces,
  opens: ['imageView'],
  delegates: ['collabAgentToolCall', 'subAgentActivity'],
  writes: ['fileChange'],
  picture: '"type":"image"',
  /**
   * Only a command that printed something has its output as the result (view.ts itemView); any other result is the
   * whole item, with what the Agent asked for in it.
   */
  output(name, result) {
    const item = itemOf(name, result);
    return item ? textsOf(item.result ?? item.contentItems ?? item.results).join('\n') : result;
  },
};

/** The item a result is; undefined when it is a command's output, or was cut. */
function itemOf(name: string, result: string): Record<string, unknown> | undefined {
  if (!result.startsWith(`{"type":"${name}"`)) return undefined;
  try {
    return JSON.parse(result) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** Every string in a value. */
function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsOf) : [];
}
