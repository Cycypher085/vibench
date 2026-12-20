import type { RelayJoinErrorCode } from '@vibench/http';
import { ApiError } from '../api/client.ts';

// Only fixed copy goes on screen. A missing or unfamiliar response can also mean the code was consumed.
const messages: Record<RelayJoinErrorCode, string> = {
  relay_join_forbidden: '请在这台 Mac 的本机网页上加入中转，也可以在终端运行 vibench relay join。',
  invite_invalid: '准入码无效。请从邮件中重新复制完整的一行。',
  invite_expired: '准入码已过期。请重新申请。',
  invite_used: '这枚准入码已用过。',
  invite_revoked: '这枚准入码已撤销。',
  already_joined: '这台 Mac 已有登记。',
  rate_limited: '尝试次数过多，请稍后再试。',
  relay_unreachable: '连不上中转，准入码尚未发送。请检查网络后再试。',
  relay_unavailable: '中转暂时无法接受加入请求，请稍后再试。',
  relay_state_error: '读写本机中转配置失败，请检查存储权限。',
  join_unknown: '加入结果未确认，准入码可能已用。',
};

export function validRelayCode(code: string): boolean {
  return /^ri_[A-Za-z0-9_-]{43}$/.test(code);
}

export const invalidCode = { text: messages.invite_invalid, check: false };

export function joinFailure(error: unknown) {
  const code =
    error instanceof ApiError && Object.hasOwn(messages, error.code)
      ? (error.code as RelayJoinErrorCode)
      : 'join_unknown';
  return {
    text: messages[code],
    check: ['join_unknown', 'invite_used', 'invite_revoked', 'already_joined'].includes(code),
  };
}
