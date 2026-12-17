import { ApiError } from './api/client.ts';
import type { CliAuthorization, CliPermission } from './api/types.ts';

// The command-line clients the account approves (kb/docs/glossary.md「命令行客户端」,
// kb/docs/server-api.md「命令行客户端」): the three permissions as the page shows them, the code a
// user types in by hand, and what the approval page shows for a request.

/** The three permissions in order, with the glossary's display name and what each lets the client do. */
export const CLI_PERMISSIONS: readonly { value: CliPermission; label: string; detail: string }[] = [
  { value: 'read', label: '只读', detail: '看概况、项目和 Issue' },
  { value: 'write', label: '读 + 创建', detail: '在只读基础上创建草稿 Issue、写评论' },
  { value: 'start', label: '读 + 创建 + 启动', detail: '在创建 Issue 时还能启动会话' },
];

/** What the approval page has chosen before the user picks one. */
export const DEFAULT_CLI_PERMISSION: CliPermission = 'read';

/** A permission's display name; a value this page does not know is shown as it came. */
export function cliPermissionLabel(permission: string): string {
  return CLI_PERMISSIONS.find((one) => one.value === permission)?.label ?? permission;
}

/**
 * A code typed by hand as the host writes it, XXXX-XXXX in capitals: case, spaces and the dash are the
 * user's to leave out. Anything that is not eight letters and digits is no code (undefined).
 */
export function normalizeUserCode(input: string): string | undefined {
  const bare = input.replace(/[\s\-‐-―]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(bare)) return undefined;
  return `${bare.slice(0, 4)}-${bare.slice(4)}`;
}

/**
 * What the approval page shows. `enter`: no code in the address, or one that is no code (`invalid`),
 * so the user types it in. A request the host knows is `pending`, `approved` or `denied`; one past its
 * twenty minutes, or a code the host never gave, is `expired` (410 authorization_expired), which also
 * wins when approving or denying found it so. Anything else went wrong on the way (`fault`).
 */
export type AuthorizationState =
  | { kind: 'enter'; invalid?: string }
  | { kind: 'loading' }
  | { kind: 'pending' | 'approved' | 'denied'; authorization: CliAuthorization }
  | { kind: 'expired' }
  | { kind: 'fault'; error: unknown };

export function authorizationState(input: {
  /** The code in the address, as it is there. */
  code: string | undefined;
  data?: CliAuthorization;
  error?: unknown;
  /** What approving or denying it answered, when that failed. */
  decisionError?: unknown;
}): AuthorizationState {
  const { code } = input;
  if (code === undefined || code === '') return { kind: 'enter' };
  if (normalizeUserCode(code) === undefined) return { kind: 'enter', invalid: code };
  if (expired(input.decisionError) || expired(input.error)) return { kind: 'expired' };
  if (input.data) return { kind: input.data.status, authorization: input.data };
  if (input.error) return { kind: 'fault', error: input.error };
  return { kind: 'loading' };
}

function expired(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'authorization_expired';
}
