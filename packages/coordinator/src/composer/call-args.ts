import { entryId } from '../entry-id.ts';

function legacyRef(value: unknown): unknown {
  if (typeof value !== 'string' || !/^#[1-9]\d*$/.test(value)) return value;
  const seq = Number(value.slice(1));
  return Number.isSafeInteger(seq) ? entryId(seq) : value;
}

/** The original call is immutable. Translate only arguments that explicitly name Thread entries. */
export function displayArgs(tool: string, args: unknown): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  const fields = args as Record<string, unknown>;
  if (tool === 'record_decision' && Array.isArray(fields.links))
    return { ...fields, links: fields.links.map(legacyRef) };
  const key =
    tool === 'set_task_status' ? 'approval_entry' : tool === 'read' ? 'id' : tool === 'list' ? 'before' : null;
  return key && Object.hasOwn(fields, key) ? { ...fields, [key]: legacyRef(fields[key]) } : args;
}
