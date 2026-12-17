import type { ProtocolError } from '@vibench/protocol';
import type { StartFailedEvent } from '@vibench/sessions';
import { type Reaction, anchorStart, errorTextOf, failed } from './context.ts';

/**
 * start_failed: the start's command failed, or the process went before it said it started (the package's
 * failStart). Either way the issue's error with the raw text, as finishLaunch made it of a launch that failed,
 * a clean exit before the start included ("That exit does not make the launch successful"; brief 决定 21 C-7).
 * The session takes the next input (retryStart, I18). A queued issue's admitted start is no different: out of the
 * queue, its failure is the session's, as the old module's (审阅组 6 B6).
 */
export function startFailed(r: Reaction, event: StartFailedEvent): void {
  anchorStart(r);
  failed(r, errorTextOf(event.error, 'Agent 进程在启动完成之前退出了'));
}

/**
 * The device refused the start's first input (a retry's fresh one, say): nothing started, and no start_failed event
 * comes to say so (B5 交给协调者 3). The same as one that came.
 */
export function startRefused(r: Reaction, error: ProtocolError): void {
  startFailed(r, { error } as StartFailedEvent);
}
