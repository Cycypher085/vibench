// A batch for the Router (kb/plans/coordinator/coordinator-loop.md「Composer」): when it was sent, then
// each entry between tags whose name does not appear as a tag in the rendered bodies.
// The user's words come as written; the coordinator package has cut the
// other long contents already.

export interface RouterBatchEntryHeader {
  /** The entry's id, as E:129. */
  id: string;
  kind: string;
  from: string;
  /** Who it is for, when not the Router. */
  to: string | null;
  /** When it happened, formatted. */
  at: string;
  expects: 'reply' | 'act' | 'info';
}

export interface RouterBatchEntry extends RouterBatchEntryHeader {
  /** The content as sent. */
  text: string;
}

export interface RouterBatchInput {
  /** When the batch is sent, formatted. */
  sentAt: string;
  /** The preferred tag suffix, used when it does not occur in an entry tag in a body. */
  suffix: string;
  entries: RouterBatchEntry[];
}

export function composeRouterBatch(input: RouterBatchInput): string {
  const tag = unusedEntryTag(input);
  const head = `Batch sent at ${input.sentAt}. ${input.entries.length === 1 ? 'One entry' : `${input.entries.length} entries`} of the Thread, each between <${tag}> tags.`;
  const entries = input.entries.map((entry) => `${entryOpening(tag, entry)}${entry.text}\n</${tag}>`);
  return [head, ...entries].join('\n\n');
}

function unusedEntryTag({ suffix, entries }: RouterBatchInput): string {
  const used = new Set<string>();
  for (const entry of entries) {
    for (const [, name] of entry.text.matchAll(/<\/?(entry-[a-z0-9]+)/g)) used.add(name!);
  }
  const preferred = `entry-${suffix}`;
  let tag = preferred;
  for (let n = 1; used.has(tag); n++) tag = preferred + n.toString(36);
  return tag;
}

function entryOpening(tag: string, entry: RouterBatchEntryHeader): string {
  const to = entry.to === null ? '' : ` to="${entry.to}"`;
  return `<${tag} id="${entry.id}" kind="${entry.kind}" from="${entry.from}"${to} at="${entry.at}" expects="${entry.expects}">\n`;
}

/** Reads a uniquely bounded body from the saved batch, using its actual entries in delivery order. */
export function batchEntryText(
  batch: string,
  id: string,
  entries: readonly RouterBatchEntryHeader[],
): string | undefined {
  const head = /^Batch sent at [^\n]*<(entry-[a-z0-9]+)> tags\.\n\n/.exec(batch);
  const index = entries.findIndex((entry) => entry.id === id);
  if (!head || index === -1) return undefined;
  const tag = head[1]!;
  // Only the first opening determines the format. A body can quote either kind of ID.
  if (batch.startsWith(`<${tag} id="#`, head[0].length))
    entries = entries.map(entry => ({ ...entry, id: entry.id.replace(/^E:/, '#') }));
  const first = entryOpening(tag, entries[0]!);
  const closing = `\n</${tag}>`;
  if (!batch.startsWith(first, head[0].length) || !batch.endsWith(closing)) return undefined;

  const firstBodyStart = head[0].length + first.length;
  const lastBodyEnd = batch.length - closing.length;
  const separators = entries.slice(1).map((entry) => `${closing}\n\n${entryOpening(tag, entry)}`);
  const earliestEnds: number[] = [];
  let after = firstBodyStart;
  for (const separator of separators) {
    const offset = batch.indexOf(separator, after);
    if (offset === -1) return undefined;
    earliestEnds.push(offset);
    after = offset + separator.length;
  }
  if (after > lastBodyEnd) return undefined;
  earliestEnds.push(lastBodyEnd);

  // Each pass leaves maximum room for the remaining headers. The forward pass proved that a complete
  // partition exists, so every separator also fits in the backward pass. Each boundary is unique
  // exactly when its earliest and latest feasible offsets agree.
  const latestEnds = new Array<number>(entries.length);
  let before = lastBodyEnd;
  latestEnds[separators.length] = before;
  for (let i = separators.length - 1; i >= 0; i--) {
    const separator = separators[i]!;
    before = batch.lastIndexOf(separator, before - separator.length);
    latestEnds[i] = before;
  }
  if (earliestEnds[index] !== latestEnds[index] || earliestEnds[index - 1] !== latestEnds[index - 1]) return undefined;
  const previous = separators[index - 1];
  const start = previous === undefined ? firstBodyStart : earliestEnds[index - 1]! + previous.length;
  return batch.slice(start, earliestEnds[index]);
}

/**
 * What follows a batch when the device restarted since the Router was last sent something. A fact only: what was
 * written before then, in this batch too, speaks of processes and readings that are gone. at: formatted.
 */
export function deviceRestarted(at: string): string {
  return `The device restarted at ${at}. Processes from before then are gone, and earlier readings of load, memory and disk are out of date.`;
}

/** A call an earlier attempt of the batch made, that took effect: the tool, its arguments as JSON, the ids it returned. */
export interface RouterDoneCall {
  tool: string;
  args: string;
  returned: string[];
}

/**
 * What a retry appends to the batch: the calls earlier attempts already made, one a line, so that the
 * Router does not do them again. Empty when there were none. ranCommands: an earlier attempt went to an
 * in-project session, whose commands are not among the calls; one sentence after them says so.
 */
export function composeDoneCalls(calls: RouterDoneCall[], ranCommands = false): string {
  const note = ranCommands ? [RAN_COMMANDS] : [];
  if (!calls.length) return note.join('');
  const lines = calls.map(
    (call) => `- ${call.tool} ${call.args}${call.returned.length ? ` → ${call.returned.join(', ')}` : ''}`,
  );
  return [
    'This batch was sent before and not finished. These calls were already made for it and took effect; do not make them again:',
    ...lines,
    ...note,
  ].join('\n');
}

const RAN_COMMANDS =
  'Commands may already have run in an earlier attempt of this batch. Check the current state before you act on it.';
