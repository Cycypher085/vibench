import type { PermissionDecision, RequestItem, Session } from './api/types.ts';
import { readOnlyRequestNote } from './session-state.ts';

// A tool the agent asked to use, for example a file to write in plan mode (kb/docs/server-api.md
// 「权限请求」): what its card says, and whether it can still be allowed or denied here.

export interface PermissionView {
  title: string;
  plate: string;
  /** The agent waits for this very call: the user can allow or deny it now. */
  decidable: boolean;
  note: string | undefined;
  /** What the user wrote to the agent when denying, as it was sent. */
  reason?: string;
}

// kb/docs/glossary.md lists these: a change goes there in the same commit.
const PLATE: Record<string, string> = { pending: '等你决定', answered: '已回答', cancelled: '已作废' };

/**
 * `readOnly`: the session's (Session.readOnly). One that can only be read decides nothing: its waiting
 * request says why, before anything a restart left (sending a message is not possible either).
 */
export function permissionView(item: RequestItem, readOnly: Session['readOnly'] = null): PermissionView {
  const title = `Agent 请求使用 ${item.toolName}`;
  const view = (plate: string, note: string | undefined, decidable = false) => ({ title, plate, decidable, note });
  const refused = item.state === 'pending' ? readOnlyRequestNote(readOnly, 'permission') : undefined;
  if (refused) return view('只能查看', refused);
  if (item.state === 'pending') {
    // The call went away with the process: allowing it would run nothing.
    if (item.detached) return view('已作废', 'Agent 的进程重启过，这次调用已经不在了。要它重新做，发消息告诉它。');
    return view(PLATE.pending!, '允许就按上面的内容执行这一次；拒绝时可以告诉它该怎么做。', true);
  }
  if (item.state === 'answered') {
    const { decision } = item;
    if (!decision) return view(PLATE.answered!, '这个请求已回答。');
    if (decision.allow) return view(decision.auto ? '已自动允许' : '已允许', undefined);
    return { ...view('已拒绝', undefined), ...(decision.reason !== undefined && { reason: decision.reason }) };
  }
  if (item.state === 'cancelled')
    return view(PLATE.cancelled!, item.closedReason === 'continued' ? '会话已经继续，这个请求已作废。' : '这个请求已作废。');
  return view(item.state, undefined);
}

/** Denied, with what the user wrote to the agent; nothing written is no reason. */
export function denyDecision(reason: string): PermissionDecision {
  return reason === '' ? { allow: false } : { allow: false, reason };
}
