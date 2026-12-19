import { cn } from 'cn';
import { TriangleAlert, X } from 'lucide-react';
import { Link } from 'react-router';
import { Lamp } from './panel.tsx';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client.ts';
import type { StartResult } from '@/lib/api/types.ts';
import { privacyFault, providerErrorWords, startFault } from '@/lib/device-error.ts';

/** The outcome of the last action, printed on the desk until the next one. */
export interface Notice {
  tone: 'fault' | 'caution';
  title: string;
  /** Raw text, shown as it came. */
  detail?: string;
  code?: string;
  /** Lines that each open a page: the label is the link, `after` follows it (主分支被占用's issues in the way). */
  links?: { label: string; to: string; after?: string }[];
  /** What the user should know, in words (not raw text). */
  note?: string;
  /** What goes on once the user confirms it; 先不 closes the notice instead. */
  confirm?: { label: string; run: () => void };
  actions?: { label: string; run?: () => void; secondary?: boolean; disabled?: boolean; reason?: string }[];
}

export function NoticeLine({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  const fault = notice.tone === 'fault';
  return (
    <div
      role="alert"
      className={cn(
        'mt-1 flex items-start gap-2 rounded-md px-2.5 py-2 text-[0.8125rem] leading-relaxed',
        fault
          ? 'border border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground text-danger-ink'
          : 'border border-[color-mix(in_oklch,var(--hand)_55%,transparent)] bg-caution-ground text-caution-ink',
      )}
    >
      {fault ? <Lamp tone="fault" size="sm" className="mt-1" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        <span className="font-bold">{notice.title}</span>
        {notice.code && <code className="ml-2 text-xs opacity-80">{notice.code}</code>}
        {notice.detail && (
          <pre className="mt-0.5 max-h-24 overflow-auto font-mono text-xs break-words whitespace-pre-wrap">
            {notice.detail}
          </pre>
        )}
        {notice.links && notice.links.length > 0 && (
          <ul className="mt-0.5 space-y-0.5">
            {notice.links.map((link) => (
              <li key={link.to} className="wrap-anywhere">
                <Link to={link.to} className="underline underline-offset-2">
                  {link.label}
                </Link>
                {link.after}
              </li>
            ))}
          </ul>
        )}
        {notice.note && <p className="mt-0.5">{notice.note}</p>}
        {(notice.confirm || notice.actions) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {notice.confirm && (
              <Button type="button" onClick={notice.confirm.run}>
                {notice.confirm.label}
              </Button>
            )}
            {notice.actions?.map((action) => (
              <div key={action.label}>
                <Button
                  type="button"
                  variant={action.secondary ? 'secondary' : 'default'}
                  disabled={action.disabled}
                  onClick={action.run}
                >
                  {action.label}
                </Button>
                {action.reason && <p className="mt-1 text-xs">{action.reason}</p>}
              </div>
            ))}
            <Button type="button" variant="ghost" onClick={onDismiss}>
              先不
            </Button>
          </div>
        )}
      </div>
      {!notice.confirm && !notice.actions && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="关闭"
          className="-m-1.5 grid size-9 shrink-0 place-items-center"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * A 2xx start is not a successful start: the answer says so in startError. device: the name of the
 * device it went to, which a privacy prompt or an unexpected error there names (lib/device-error.ts).
 */
export function startNotice(
  result: Pick<StartResult, 'startError'>,
  what: string,
  device?: string,
): Notice | undefined {
  const { startError } = result;
  if (!startError) return undefined;
  if (startError.code === 'project_not_git')
    return { tone: 'fault', title: `${what}失败`, detail: startError.message, code: startError.code };
  if (startError.code === 'dispatcher_offline') {
    return { tone: 'caution', title: 'Dispatcher 不在线', detail: `什么都没发生，可以稍后再${what}。` };
  }
  const fault = startFault(startError, device, what);
  return {
    tone: 'fault',
    title: fault.reason ? `${what}失败：${fault.reason}` : `${what}失败`,
    code: startError.code,
    ...(fault.detail ? { detail: fault.detail } : {}),
    ...(fault.note ? { note: fault.note } : {}),
  };
}

/**
 * A request that failed. device: the name of the device it went to, which a command macOS privacy
 * held there names (409 privacy_*, said as the editing page says it); 设备 when not known.
 */
export function noticeOf(title: string, error: unknown, device?: string): Notice {
  if (!(error instanceof ApiError)) return { tone: 'fault', title, detail: String(error) };
  if (error.code === 'project_not_git') return { tone: 'fault', title, detail: error.message, code: error.code };
  // Not a fault: an answer to a question of the session is being submitted, and nothing happened.
  // What was written can go once the answer is through; the server's text says so.
  if (error.code === 'answer_submitting') return { tone: 'caution', title, detail: error.message };
  if (providerErrorWords(error.code)) {
    const fault = startFault(error, device, '试一次');
    return { tone: 'fault', title: `${title}：${fault.reason}`, code: error.code, note: fault.note };
  }
  const privacy = privacyFault(error, device, '试一次');
  if (privacy) {
    const { title: reason, hint, detail } = privacy;
    return {
      tone: 'fault',
      title: `${title}：${reason}`,
      code: error.code,
      ...(detail ? { detail } : {}),
      note: hint!,
    };
  }
  const detail = [error.message, error.detail].filter(Boolean).join('\n');
  return { tone: 'fault', title, code: error.code, detail };
}

/** A request, or a resume's startError (KI-132), whose message may or may not have reached the agent. */
export function deliveryUnknownNotice(error: { code: string; message: string; detail?: string }): Notice {
  return {
    tone: 'caution',
    title: '不确定送到没有',
    code: error.code,
    detail: [error.message, error.detail].filter(Boolean).join('\n'),
    note: 'Agent 可能已经收到。先看会话里它之后有没有回应，没有回应再发一次。',
  };
}
