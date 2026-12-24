const example = 'Release: waiting for approval\n  T1: needs a date Q2\n  T2 T3-T5\n  A public guide still needs a Task';
export const overviewInstructions = `The user asks for an Overview. Call get_overview_materials first, then read IDs only where needed. Reuse previous work lines unless the scope changed. Keep the previous order, including completed lines, and append any new lines at the end. Group new work by what the user calls it, not by Worker. Compare the goal and original request with the Tasks for work without a Task. Include every Task once, even done and dropped ones. Put only decisions or actions that require the user in waiting, citing open Questions and blocking Flags. Files waiting for their review and files they shelved are listed on the card automatically, so leave them out of waiting. Cite sources inline (T1, Q2, F3, D4, A5-1, E:6) where known. Do not guess. Use the user's language. Write the card with write_overview and finish with one sentence. Do not start work, open Workers, send messages or change any records for this request, even to fix an incorrect status.`;
export const overviewWords = {
  get: 'Get the goal, previous work lines, all Tasks and supporting records for /overview.',
  write:
    'Save the Overview card on the Thread. If asked for corrections, call once more with just those lines, omitting highlight.',
  lines:
    'One flush-left header per work line: name: current situation. Indent Task rows and start each with IDs, optionally followed by what is happening or blocking it. Group finished IDs with spaces or ranges. Indented rows without leading IDs are work without a Task. Omit titles and statuses, supplied automatically. Example:\n' +
    example,
  waiting:
    'One action or decision only the user can take per line, most blocking first. Start with the affected Task IDs and cite Questions or Flags.',
  highlight: 'The single most important thing to notice in one or two sentences.',
  missing: 'This batch contains no /overview.',
  saved: 'Overview saved.',
};
export function overviewCorrection(
  missing: string[],
  duplicates: { n: number; first: { line: number; name: string }; second: { line: number; name: string } }[],
  unknown: { line: number; n: number }[],
  raw: boolean,
) {
  return [
    'Overview saved. Call write_overview once more with just the corrected lines under their headers. Omit highlight.',
    missing.length ? 'Missing: ' + missing.join(', ') : '',
    ...duplicates.map(
      ({ n, first: a, second: b }) =>
        `T${n} on line ${a.line} (${a.name}) and line ${b.line} (${b.name}). Give only the one to keep.`,
    ),
    ...unknown.map(({ n, line }) => `T${n} on line ${line} does not exist. Kept as text, no correction needed.`),
    raw ? 'No Tasks recognized. Example:\n' + example : '',
  ]
    .filter(Boolean)
    .join('\n');
}
type Material = { id: string; detail: string };
export function overviewMaterials(
  groups: Record<
    'goal' | 'first' | 'previous' | 'unplaced' | 'active' | 'finished' | 'open' | 'decisions' | 'workers',
    Material[]
  >,
) {
  const labels = {
    goal: 'Goal and Status',
    first: 'Original request',
    previous: 'Previous lines',
    unplaced: 'Unplaced',
    active: 'Unfinished',
    finished: 'Done or dropped',
    open: 'Open Questions, Flags and files for the user',
    decisions: 'Decisions',
    workers: 'Working Workers',
  };
  const keys = Object.keys(labels) as (keyof typeof labels)[];
  const limits = new Map<keyof typeof labels, number>();
  function render() {
    return keys
      .filter((k) => groups[k].length)
      .map((k) =>
        [
          labels[k],
          ...groups[k].map(({ id, detail }) => {
            const max = limits.get(k) ?? 20000;
            const words = Array.from(detail);
            const label = k === 'previous' ? Array.from(id).slice(0, max).join('') : id;
            return [label, words.length <= max ? detail : max ? words.slice(0, max - 1).join('') + '…' : '']
              .filter(Boolean)
              .join(' ');
          }),
        ].join('\n'),
      )
      .join('\n\n');
  }
  let result = render();
  for (const k of ['finished', 'decisions', 'first', 'goal', 'previous', 'active', 'open', 'workers'] as const) {
    for (const size of [120, 48, 12, 0]) {
      if (Array.from(result).length <= 20000) return result;
      limits.set(k, size);
      result = render();
    }
  }
  return Array.from(result).slice(0, 20000).join('');
}
export function overviewRead(at: string, items: string[]) {
  return ['Overview · ' + at, ...items.map((text, i) => `${i + 1}. ${text}`)].join('\n');
}
