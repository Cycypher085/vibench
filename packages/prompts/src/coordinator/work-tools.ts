import { NO_ANSWER } from '../blocks/answers.ts';
import { roleDescription } from './roles.ts';

export const callerRefusal = (reason: 'unknown' | 'ended' | 'mismatch' | 'archived' | 'replaced') =>
  ({
    unknown: 'Unknown or replaced session for this Coordinator. Stop making calls from this session.',
    ended: 'This Coordinator has ended. Stop making calls here.',
    mismatch: 'The MCP address does not match the registered caller. Report the connection mismatch.',
    archived: 'This Worker is archived. End this turn.',
    replaced: 'This session was replaced. End this turn.',
  })[reason];
export const workToolsText = {
  ask_user:
    'Ask the user one to four related Questions in a single call. Write each as one line ending in a question mark. Explain what waits in impact and each trade-off in the option description. Set for_worker to ask the whole group on behalf of one Worker whose reply supplies the details.',
  cancel_question: 'Cancel an open Question when later information resolves it. Give the reason.',
  open_worker:
    'Open a Worker with a permanent name and initial message. Assign an existing Task for scoped work. The call returns immediately.',
  message_worker:
    'Send a message to an active Worker. Pass task only when assigning a Task this Worker does not have, assigning verification (pass the Task being verified), or reassigning a Task after reactivation. The Worker receives only the Task ID and title and reads the Task itself if it does not know it. A working Worker receives the message during its turn. Refused while the user has taken over this Worker.',
  interrupt_worker:
    'Interrupt the current turn of a working Worker so that it stops what it is doing. Background tasks keep running. To change its direction, call this first, wait for the result, then call message_worker; never call both in the same step. Refused while the user has taken over this Worker.',
  archive_worker:
    'Stop and archive a Worker and return its unfinished Tasks. A doing or submitted Task must keep an active implementer. Refused while the user has taken over this Worker.',
  create_task: 'Create a Task with fixed content and optional parent or dependencies.',
  drop_task:
    'Drop a Task and its unfinished children and dependants. A material scope change requires replacement Tasks. The Router directs affected Workers after the drop.',
  add_task_note:
    'Append one sentence on progress to an assigned Task when a stage finishes, the approach changes or a long wait begins. Skip routine steps. A progress note does not wake the Router.',
  set_task_status:
    'Before a Task is done, pass id and note without status to append a note by itself. Mark delivered work submitted. Mark it done only with an entry explicitly approving this revision from the user or an independent Worker, unless the user guidelines accept the implementer’s own evidence, in which case cite its evidence entry. Use a new Task depending on this one for any work after done.',
  open_flag:
    'Record a finding the user needs to know or an action only the user can take, its impact and whether it blocks work.',
  update_flag: 'Update an open Flag or close it.',
};

export type QuestionAnswerItem =
  | { ref: string; question?: string; option?: string; text?: string; skipped?: false }
  | { ref: string; question?: string; skipped: true };

function questionHeading(item: QuestionAnswerItem): string {
  return item.question ? `${item.ref} · ${item.question}` : item.ref;
}

export function questionAnswersSummary(items: readonly QuestionAnswerItem[]): string {
  return items
    .flatMap((item) =>
      item.skipped ? [questionHeading(item), NO_ANSWER] : [questionHeading(item), item.option, item.text],
    )
    .filter(Boolean)
    .join(' · ');
}

export function questionAnswersText(items: readonly QuestionAnswerItem[], note?: string): string {
  const answers = items
    .map((item) => {
      if (item.skipped) return `${questionHeading(item)}\n${NO_ANSWER}`;
      const option = item.option === undefined ? undefined : `Option: ${item.option}`;
      return [questionHeading(item), option, item.text].filter((value) => value !== undefined).join('\n');
    })
    .join('\n\n');
  return note?.trim() ? `${answers}\n\nGroup note:\n${note}` : answers;
}
export const openQuestionReminder = (refs: string[]) =>
  refs.length ? ' Open Questions: ' + refs.join(', ') + '. Decide whether to cancel them.' : '';
export const taskTurnInstruction = 'In your final reply this turn, explain which Tasks you changed and why.';
export const workParam: Record<string, string> = {
  questions: 'One to four related Questions in the order the user should answer them.',
  question: 'One-line question for the user.',
  options: 'At least two options with distinct names and optional descriptions.',
  recommend: 'Name of the recommended option.',
  for_worker: 'Active Worker asking this whole group of Questions.',
  name: 'Permanent name saying what the Worker does, such as export-planning or cli-pull. Leave out the role.',
  message: "Message for this assignment. Preserve the user's own words where possible.",
  role: roleDescription,
  task: 'Task ID: T followed by a positive integer without leading zeros.',
  cwd: 'Absolute working directory.',
  agent: 'Agent to run.',
  provider:
    'Claude only. Pass subscription or api only when the user explicitly requests that Provider. Omit the field to inherit the role default.',
  model: 'Model to use.',
  effort: 'Reasoning effort.',
  can_write_tasks: 'Whether this Worker can create and drop Tasks. Omit to use the role setting.',
  title: 'Short title.',
  content:
    'For settled work, detailed scope, boundaries and completion criteria. For unsettled work, copy the user’s words unchanged (preserve all characters including ，。？！： and line breaks) and add only facts with their sources and existing limits, with no steps, suspected causes, outline or extra requirements of your own. Fixed after creation.',
  parent: 'Parent Task ID.',
  depends_on: 'Prerequisite Task IDs.',
  reason: 'Reason for this action.',
  id: 'Short ID of the record.',
  status: 'New status.',
  note: 'Progress in at most 200 Unicode code points.',
  approval_entry: 'Approval entry ID: E: followed by a positive integer without leading zeros.',
  impact: 'Impact if this remains unresolved.',
  blocking: 'Whether this blocks work.',
  state: 'Current situation, or the exact steps for a user action.',
  links: 'Related record IDs. Artifact IDs require a version, e.g. A5-1 or A5-2.',
};
export const notifyRouterText = {
  description:
    'Use this only when you will keep working and have a finding the Router should know. The message goes into the next batch without waking the Router. Use add_task_note for progress on an assigned Task. If you need an answer or have finished, end the turn with your reply.',
  message: 'What the Router should know while you continue working.',
  blank: 'Write a non-blank message.',
  recorded: 'The Router will see your message in its next batch. Keep working and give your final reply when ready.',
};
export const taskNoteRecorded = 'Progress recorded.';
export const taskNoteReadOption = 'Use all to read the entire Task note history; the default is the latest ten.';
export const workerOpened = (name: string, instructionsOnly?: 'codex' | 'agy') =>
  'Accepted ' +
  name +
  '. Do not reopen this Worker. A startup failure will be reported separately.' +
  (instructionsOnly
    ? ` ${instructionsOnly === 'agy' ? 'Antigravity' : 'Codex'} follows the read-only request through instructions only. All tools remain available.`
    : '');
export const workerMessaged = (name: string, working: boolean) =>
  'Queued input for ' + name + '.' + (working ? ' It will be delivered during the turn.' : '') + ' Do not resend it.';
export const workerInterrupted = (name: string) =>
  'Interrupt requested for ' +
  name +
  '. Its turn record will say how the turn ended. Send new instructions with message_worker if needed.';
export function workResult(action: 'archived' | 'ready' | 'dropped', items: string[]) {
  const list = items.join(', ') || 'none';
  switch (action) {
    case 'archived':
      return 'Unfinished Tasks: ' + list + '.' + (items.length ? ' Arrange the next step for each.' : '');
    case 'ready':
      return 'Newly ready: ' + list + '.' + (items.length ? ' Arrange work on these Tasks.' : '');
    case 'dropped':
      return (
        'Dropped Tasks: ' +
        list +
        '. The Router directs Workers still working on these Tasks. A Worker that dropped Tasks reports their IDs and reasons to the Router in its final reply this turn.'
      );
  }
}
export function readToolText(worker: boolean, fullContext: boolean) {
  const what = worker
    ? 'tasks, decisions, flags, workers, questions or artifacts'
    : 'tasks, decisions, flags, workers, questions, artifacts, reminders or entries';
  const entries = !worker || fullContext;
  const records = 'Task, Decision, Flag, Question, Artifact' + (worker ? '' : ', reminder');
  const id =
    'Use the Worker name or a prefix followed by a positive integer without leading zeros. Prefixes: T for a Task, D for a Decision, F for a Flag, A for an Artifact, Q for a Question' +
    (worker ? '' : ', R for a reminder') +
    (entries ? ' and E: for an entry.' : '.');
  return {
    what,
    archived: 'Include archived Workers.',
    id,
    list: 'List ' + what + ', one per line.' + (worker ? '' : ' Reminders are pending only, earliest due first.'),
    read:
      'Read a ' +
      records +
      (entries ? ', entry or Worker' : ' or Worker') +
      '. A Question includes its options and any answer. For Artifacts, use a versioned ID like A5-1 or A5-2 to read that version and see the latest ID. You get records only; to see the file, read its original path, which gives the file as it is now.' +
      (worker
        ? ''
        : ' Overview and Recap cards are omitted from new session briefs, so when the user refers to one, use id /overview or /recap to read the latest saved card.'),
    status:
      'Read the current Status, Tasks, Decisions, active Workers and open Flags and Questions.' +
      (worker ? '' : ' Includes recent entries, pending reminders, role defaults and device choices.'),
  };
}
