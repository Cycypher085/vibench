export const recapWords = {
  refs: 'IDs this rests on: E:, T, Q, D, F or A followed by a number. Always specify the Artifact version, e.g. A5-1 or A5-2. Cite the entry that says it, not the /recap message.',
  get: "Get what happened from a start up to the user's /recap: every Task, Question, Decision, Flag and Artifact touched, as it stands now, and one line for each message and reply. Give at most one start. With none, it starts from the user's last message before /recap.",
  since_entry: 'An entry ID, such as E:473.',
  since_time: 'A time with its UTC offset, such as 2026-12-16T14:00+08:00.',
  since_message: "Words from one of the user's own messages, as they wrote them.",
  write:
    'Write the recap the user asked for with /recap. Call get_recap_materials first. The user reads it as a card on the Thread.',
  headline: 'One sentence with what matters most to the user now, starting with what waits for them.',
  outcome:
    'What came of the message or matter the recap starts from: the answer itself, not that it was answered. If nothing has come of it yet, say where it stands. Leave it out when the recap starts from a time.',
  waiting: 'What only the user can do or decide, including what a reply left to them without asking a Question.',
  findings: 'What the user needs to know and has not acted on: risks, gaps, surprises.',
  done: 'Work that finished, with its result and whether it was verified.',
  decided: 'What the user settled, including answers to Questions.',
  running: 'Work still going on and what it waits for.',
  text: 'One or two plain sentences that make sense without opening the references.',
};
export const recapErrors = {
  missing: 'This batch contains no /recap.',
  written: 'A recap was already written for this batch. Do not repeat it.',
  start: 'Give at most one start.',
  time: 'Use an ISO time with offset no later than the request.',
  entry: 'No such entry before this request.',
  choose: 'Expected one matching message. Choose a since_entry from these recent user messages:',
  first: 'Call get_recap_materials successfully first.',
  outcome: 'Include outcome for the starting user message.',
  refs: 'Use existing visible references, excluding the request itself.',
  saved:
    'Recap written. For this request, reply just once, in the user’s language, with the equivalent of “Recap ready.” No progress update.',
};
export function recapInstructions(now: string, previous?: number) {
  return `[Added by the system]
The user asks for a recap of the Thread up to this message. Anything they wrote after /recap says where to start or what to focus on. Assume they have not followed the Thread since that start and may have missed any reply, including the answer to their own message. Answers to Questions do not show that they read anything else.

It is now ${now} for the user.${previous ? ` Their previous recap was E:${previous}.` : ''}

1. Call get_recap_materials with the start they asked for, or with no start if they named none.
2. Read every entry whose line does not tell you enough.
3. Call write_recap:
   - Say how things stand now. When a matter was raised and later settled, give only the outcome.
   - Include what a reply mentioned in passing if the user has to act on it or would be surprised to learn it later.
   - Read the answer to the starting message in full. Check the ends of replies for offers to continue, choices and checks left to the user. Put each still-open choice or check in waiting, even if optional or related to the outcome. Name the subject of each choice.
   - Account for every Task, Question, Decision, Flag and Artifact in the materials. Group related ones. Leave one out only if it does not matter to the user.
   - If the user sent other messages after the start, say what came of each.
   - Leave out routine steps. Put each matter in one section only.

Do not start or change work because of this request. After write_recap, end the turn with one short sentence that adds nothing to the recap. Handle other entries in this batch as usual.`;
}
type ObjectLine = { id: string; text: string; open: boolean };
type Message = { id: string; who: string; text: string; worker: boolean };
function clip(text: string, n: number) {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > n ? line.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, '') + '…' : line;
}
export function recapMaterials(
  from: number,
  until: number,
  start: { at: string; text: string } | null,
  objects: ObjectLine[],
  messages: Message[],
) {
  function render(width: number, omit = false) {
    const lines = [`Materials for this recap: E:${from} to E:${until}.`];
    if (start) {
      lines.push(`It starts from the user's message E:${from}, ${start.at}:`);
      if (width === 160) {
        for (const line of start.text.split('\n')) lines.push(...(line.match(/.{1,160}/gu) ?? ['']));
      } else lines.push(clip(start.text, width));
    }
    for (const open of [false, true]) {
      lines.push(
        open
          ? 'Still open from before the start'
          : 'Tasks, Questions, Decisions, Flags and Artifacts touched, as they stand now',
      );
      for (const obj of objects) if (obj.open === open) lines.push(clip(obj.id + ' ' + obj.text, width));
    }
    lines.push('Messages, replies and failures, one line each');
    const skipped = [];
    for (const m of messages) {
      if (omit && m.worker) skipped.push(m.id);
      else lines.push(clip(m.id + ' ' + m.who + ' · ' + m.text, width));
    }
    if (skipped.length)
      lines.push('Worker replies omitted (read by ID):', ...(skipped.join(' ').match(/.{1,150}(?: |$)/g) ?? []));
    return lines.join('\n');
  }
  let text = render(160);
  if (text.length > 12000) text = render(60);
  if (text.length > 12000) text = render(60, true);
  for (let n = 48; text.length > 12000 && n >= 12; n -= 6) text = render(n, true);
  // Preserve the IDs even when a Thread has more mandatory rows than fit as one line each.
  if (text.length > 12000) {
    const ids = [...objects.map((o) => o.id), ...messages.map((m) => m.id)];
    const packed = ids.join(' ').match(/.{1,150}(?: |$)/g) ?? [];
    return [`E:${from} to E:${until}. Read these records by ID:`, ...packed].join('\n');
  }
  return text;
}
