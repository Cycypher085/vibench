import { modelList, type ModelCatalog } from './preference.ts';
const messages = {
  coordinator_closed: 'Coordinator is not open. Stop making calls here.',
  invalid_name:
    'Invalid worker name. Use at most 32 lowercase letters, digits or hyphens, starting with a letter and ending with a letter or digit. Avoid reserved names (user, router, system) and a single letter followed only by digits.',
  duplicate_name:
    'Worker names are permanent. Archiving a Worker does not free its name. Choose a new name and call open_worker now without asking the user.',
  empty_brief: 'Supply a non-blank initial message and call open_worker again.',
  relative_cwd: 'Supply an absolute directory.',
  unknown_worker: 'Unknown Worker. List Workers and choose an active Worker.',
  archived_worker: 'Worker archived. Give outstanding work to an active Worker or open a Worker with a new name.',
  no_current_session:
    'Worker has no current session. Assign any outstanding Task to an active Worker or open a Worker with a new name.',
  invalid_task_note: 'Supply a non-blank progress note of at most 200 Unicode code points.',
  note_task_status: 'Choose an assigned Task that is doing or submitted.',
  note_task_assignment: 'Choose a Task assigned to you, or ask the Router to assign this Task.',
  empty_status: 'Supply a status or note.',
  approval_required: 'Supply approval_entry for done and omit it for other updates.',
  invalid_approval:
    'Choose a user message, user answer, or Worker reply as approval. If the work has no approval yet, arrange independent verification or ask the user to approve it before marking it done.',
  completed_task:
    'This Task is already complete. Keep its record and create a new Task depending on it for follow-up work.',
  invalid_question:
    'Supply at most four Questions. For each, give the question and its impact, at least two distinct non-blank option names, and recommend one of those options.',
  question_not_open: 'Choose an open Question. Use list to check its current status.',
  missing_cancel_reason: 'Supply a non-blank reason for cancelling the Question.',
  closed_flag: 'Choose an open flag.',
  worker_taken_over:
    'The user has taken over this Worker. Wait for the user to hand it back. If its work blocks something else, ask the user with ask_user.',
  worker_input_pending:
    'This Worker has an earlier input waiting for delivery. Wait for its next update before deciding whether to send your message again.',
  worker_settling:
    "This Worker's session has just changed and its record has not reached the Thread yet. Wait for that record, then decide whether to send this message again.",
  empty_flag_update: 'Supply a change to the flag.',
  worker_background_only:
    'This Worker has no turn to interrupt: only its background tasks are running. Message the Worker to check or stop them first. Archive it if that fails.',
  worker_not_working:
    'This Worker is not working, so there is no turn to interrupt. If it is still starting or resuming, messages already sent reach it once it runs.',
} as const;
export type WorkRefusal =
  | { kind: 'unknown_role'; names: string[] }
  | { kind: 'role_models_unavailable'; models: string[]; catalog: ModelCatalog }
  | { kind: keyof typeof messages }
  | { kind: 'unavailable_agent' | 'unknown_model' | 'unsupported_effort'; choices: string[] }
  | { kind: 'missing_question'; ref: string }
  | { kind: 'missing_artifact'; ref: string; versions: string[] }
  | { kind: 'missing_task'; n: number }
  | {
      kind: 'worker_failing';
      name: string;
      failStreak: number;
      error?: {
        message?: string;
        detail?: string;
        code?: string;
        exitCode?: number | null;
        nativeReason?: string;
      } | null;
    }
  | { kind: 'last_implementer'; tasks: number[] };
export function workRefusalText(reason: WorkRefusal): string {
  switch (reason.kind) {
    case 'unknown_role':
      return 'unknown_role. Available roles: ' + reason.names.join(', ');
    case 'role_models_unavailable':
      return (
        'role_models_unavailable. Ask the user which agent and model to use before opening this Worker. Requested ' +
        reason.models.join(', ') +
        '. Available models:\n' +
        modelList(reason.catalog)
      );
    case 'missing_question':
      return `${reason.ref} is not a Question in this Coordinator. List Questions and use an existing ID.`;
    case 'missing_artifact':
      if (reason.versions.length)
        return `Specify an existing Artifact version instead of ${reason.ref}. Available: ${reason.versions.join(', ')}. Latest: ${reason.versions.at(-1)}.`;
      return `No such Artifact version: ${reason.ref}. List Artifacts and use an existing ID.`;
    case 'missing_task':
      return `T${reason.n} is missing or dropped. List Tasks and choose one that has not been dropped.`;
    case 'worker_failing': {
      const { name, failStreak, error } = reason;
      const latest =
        error?.message ??
        error?.detail ??
        error?.code ??
        (error?.exitCode != null
          ? `process exited with code ${error.exitCode}`
          : (error?.nativeReason ?? 'no error details available'));
      return (
        `Worker ${name} has ${consecutiveFailures(failStreak)}. Most recent failure: ${latest}. ` +
        'Tell the user what happened and ask how to proceed with ask_user. Do not send this Worker more messages. ' +
        'It comes back once the user talks with it directly; after that you can message it again. ' +
        'Open another Worker for the same work only if the user asks.'
      );
    }
    case 'last_implementer':
      return (
        'This is the last active implementer for ' +
        reason.tasks.map((n) => 'T' + n).join(', ') +
        '. Assign each Task to another Worker who will implement it, or mark it dropped, then archive this Worker.'
      );
    case 'unavailable_agent':
      return reason.choices.length
        ? 'Agent unavailable. Choose an available Agent: ' + reason.choices.join(', ') + '.'
        : 'No Agent is available. Ask the user to make an Agent available on this device.';
    case 'unknown_model':
      if (!reason.choices.length)
        return 'This device lists no models for the selected Agent. Check the role defaults in read_status. If they are usable and meet the request, retry open_worker without agent, model or effort. Otherwise choose a listed Agent and model that fit the request and role. If none fit, ask the user to make the required model available on this device.';
      return 'Unknown model. Choose an available model: ' + reason.choices.join(', ');
    case 'unsupported_effort':
      if (!reason.choices.length)
        return 'This device lists no effort options for this selection. Check the role defaults in read_status. If effort is optional and omitting it leaves it unset, retry open_worker without effort. Otherwise choose a listed Agent and model that support the required settings and role. If none fit, ask the user how to proceed.';
      return 'Unsupported effort. Choose a supported effort: ' + reason.choices.join(', ');
    default:
      return messages[reason.kind];
  }
}

export function consecutiveFailures(count: number): string {
  return `${count} consecutive ${count === 1 ? 'failure' : 'failures'}`;
}
