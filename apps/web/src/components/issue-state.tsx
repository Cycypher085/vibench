import type { Issue, Session } from '@/lib/api/types.ts';
import { attentionLamp, type CategoryOf } from '@/lib/attention.ts';
import { isBlank } from '@/lib/forms.ts';
import { issueStatusLabel, sessionStatusLabel } from '@/lib/labels.ts';
import { isPaused, sessionActivity } from '@/lib/session-state.ts';
import { type LampTone, Plate, type PlateTone } from './panel.tsx';
import { displayStatus } from '@/lib/workflow-state.ts';

export interface Indication {
  tone: LampTone;
  /** The lamp breathes while claude works. */
  working: boolean;
  text: string;
}

/**
 * How the issue stands: its words, and its lamp before what waits for the user is laid over it
 * (`issueLamp`, which the lamps draw). Read from the session, not from the issue's status: after a
 * turn the issue stays "running" while claude waits for the user. Waiting for the usage limit is
 * not a fault: unlit while the server will continue at the reset, white (idle) when only the user's
 * 继续 goes on, at work while a continue is on its way, whatever became of the process meanwhile.
 * A draft is white, as idle. `session` is the one the desk is for: the main session unless the
 * Workbench shows an older one.
 */
export function indicationOf(issue: Issue, awaitingAnswer?: boolean, session: Session | null = issue.run.session): Indication {
  // The issue's fault and its wait for the usage limit are its main session's: an older one says only how it stands itself.
  const main = session === issue.run.session || session?.id === issue.run.session?.id;
  const fault = main && issue.run.status === 'error';
  if (!session) {
    // Never started: by the status shown, a closed draft as Done or Cancelled.
    const shown = displayStatus(issue);
    if (shown === 'draft') return { tone: 'idle', working: false, text: '草稿，还没有启动' };
    return { tone: fault ? 'fault' : 'off', working: false, text: fault ? '启动失败' : issueStatusLabel(shown) };
  }
  // Nothing goes on in it any more; the composer's place says why and how to go on (readOnlyNote).
  if (session.readOnly != null) return { tone: fault ? 'fault' : 'off', working: false, text: '只能查看' };
  if (session.compaction) return { tone: 'work', working: true, text: '正在压缩上下文…' };
  if (session.report?.status === 'reporting') return { tone: 'work', working: true, text: '整理中' };
  const activity = sessionActivity(session);
  // The detail control desk keeps its current-turn timeline rules. Lists use the Server summary.
  const waiting = awaitingAnswer === undefined
    ? session.waitingForUser
    : activity === 'working' && awaitingAnswer ? 'question' : null;
  if ((activity === 'working' || activity === 'idle') && waiting) {
    const text = { question: 'Agent 在等你回答', plan: 'Agent 在等你审阅', other: 'Agent 在等你处理' }[waiting];
    return { tone: 'ask', working: false, text };
  }
  if (main && issue.run.status === 'usage_limited' && activity !== 'working') {
    const wait = session.usageLimit;
    if (wait?.phase === 'continuing' || activity === 'starting') return { tone: 'work', working: true, text: '正在继续…' };
    return { tone: wait?.continueAt ? 'off' : 'idle', working: false, text: '等待额度重置' };
  }
  switch (activity) {
    case 'starting':
      return { tone: 'work', working: true, text: '启动中' };
    case 'working':
      return { tone: 'work', working: true, text: 'Agent 正在工作' };
    case 'idle':
      return fault
        ? { tone: 'fault', working: false, text: '出错了，进程还在' }
        : { tone: 'idle', working: false, text: '等你回复' };
    case 'stopped':
      // Paused, it waits on the user as an idle session does: the user's reply resumes it. What it
      // waits on is the server's summary here too, the desk's timeline has no turn going on.
      if (isPaused(session) && !fault) {
        const on = session.waitingForUser;
        const text = on ? { question: 'Agent 在等你回答', plan: 'Agent 在等你审阅', other: 'Agent 在等你处理' }[on] : '等你回复';
        return { tone: on ? 'ask' : 'idle', working: false, text };
      }
      if (session.status === 'interrupted') return { tone: fault ? 'fault' : 'off', working: false, text: '会话已中断' };
      if (session.status === 'failed') {
        return { tone: 'fault', working: false, text: session.startedAt === null ? '启动失败' : '进程异常结束' };
      }
      return { tone: fault ? 'fault' : 'off', working: false, text: '进程已结束' };
    default:
      return { tone: fault ? 'fault' : 'off', working: false, text: `会话状态：${sessionStatusLabel(session.status)}` };
  }
}

/**
 * The colour of the issue's lamp (lists, the board, the sidebar, the composer's status): while the
 * issue waits for the user, its reason's category's (`attentionLamp`, as the user grouped them), so
 * the lamp and 待你处理 say the same; how it stands (`indication`) otherwise, and while claude is
 * at work, its lamp breathing. Only the main session's lamp says the issue waits: an older one's says
 * how it stands itself. The words stay `indication.text`.
 */
export function issueLamp(
  issue: Issue,
  indication: Indication,
  categoryOf: CategoryOf,
  session: Session | null = issue.run.session,
): LampTone {
  const main = session === issue.run.session || session?.id === issue.run.session?.id;
  if (!main || !issue.run.attention || indication.working) return indication.tone;
  return attentionLamp(issue.run.attention.reason, categoryOf);
}

const PLATE_OF_STATUS: Record<string, PlateTone> = {
  draft: 'faint',
  running: 'ink',
  error: 'red',
  // Waiting for the usage limit to reset is not a fault.
  usage_limited: 'ink',
  waiting: 'ink',
  needs_attention: 'amber',
  pending_acceptance: 'ink',
  pending_merge: 'ink',
  done: 'ink',
  cancelled: 'faint',
};

export function IssueStatusPlate({ status }: { status: string }) {
  return <Plate tone={PLATE_OF_STATUS[status] ?? 'unknown'}>{issueStatusLabel(status)}</Plate>;
}

/** Marks an issue whose description, the text claude receives, is still empty: it cannot start until written. */
export function NoDescriptionPlate({ issue }: { issue: Issue }) {
  if (!isBlank(issue.description)) return null;
  return <Plate tone="empty">无描述</Plate>;
}
