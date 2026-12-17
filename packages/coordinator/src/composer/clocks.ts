import { conversationIdleText, quietText, reminderDueText, workerIdleText, workerStalledText } from '@vibench/prompts';
import type { EntryRow } from '../schema.ts';
import type { ClockRecordContent, WorkerStalledContent } from '../types.ts';

// The records the clocks write (kb/plans/coordinator/clocks-and-recovery.md「四种系统记录」, 10b) as the
// Router reads them: the words are @vibench/prompts'; here how long is worked out (the record's time less
// where it counts from). entryText (batch.ts) asks here first.

const lasted = (entry: EntryRow, since: string) => Date.parse(entry.at) - Date.parse(since);

/** Historic records use their entry time. Live reads use the time of the read. */
export function backgroundInput(tasks: unknown, at: string) {
  const details = tasks as WorkerStalledContent['backgroundTaskDetails'];
  if (!details?.length) return undefined;
  return {
    tasks: details.map((task) => ({ ...task, lastedMs: Date.parse(at) - Date.parse(task.startedAt) })),
  };
}

/** A clock's record's text; null: the entry is no clock's record. */
export function clockRecordText(entry: EntryRow): string | null {
  if (entry.kind !== 'system.event') return null;
  const content = entry.content as unknown as ClockRecordContent;
  switch (content.event) {
    case 'reminder_due':
      return reminderDueText(content.reminders);
    case 'worker_stalled':
      return workerStalledText({
        ...content,
        background: backgroundInput(content.backgroundTaskDetails, entry.at),
        lastedMs: lasted(entry, content.since),
      });
    case 'conversation_idle':
      return conversationIdleText({ ...content, lastedMs: lasted(entry, content.since) });
    case 'worker_idle':
      return workerIdleText({ ...content, lastedMs: lasted(entry, content.since) });
    case 'quiet':
      return quietText(content);
    default:
      return null;
  }
}
