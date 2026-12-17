import { isIos } from './push-support.ts';

// The hosted page before it is paired (kb/plans/2026-10-29-hosted-pwa-relay/index.md PRD 功能 2 第 1 步, and
// kb/plans/2026-10-29-hosted-pwa-relay/relay-service.md「托管 Web 构建与发布交接」): 连接你的 Mac, and the probe page.

/** What the shell reads of the device. */
export interface ShellDevice {
  userAgent: string;
  /** navigator.maxTouchPoints: an iPad's Safari calls itself a Mac. */
  maxTouchPoints: number;
  /** Opened from the home screen (display-mode: standalone, or iOS's navigator.standalone). */
  standalone: boolean;
}

/**
 * An iPhone or iPad's browser, not the home screen app: the page asks to be added to the home screen
 * first, since the two keep their storage (the pairing, the login) apart and only the app gets
 * notifications.
 */
export function asksForHomeScreen(device: ShellDevice): boolean {
  return isIos(device.userAgent, device.maxTouchPoints) && !device.standalone;
}

/** The probe page's address: linked from nowhere, opened by typing it (brief 决定 14). */
export const PROBE_PATH = '/probe';

export function isProbePath(pathname: string): boolean {
  return pathname === PROBE_PATH || pathname === `${PROBE_PATH}/`;
}
