import type { RelayJoinErrorCode } from '@vibench/http';
import { AppError } from '../errors.ts';
import { tunnelContextOf } from '../relay/ingress.ts';
import { webRequestOrigin } from './web-entry.ts';

const errors: Record<RelayJoinErrorCode, [number, string]> = {
  relay_join_forbidden: [403, '请在这台 Mac 的本机网页上加入中转。'],
  invite_invalid: [400, '准入码无效，请重新复制完整的准入码。'],
  invite_expired: [410, '准入码已过期，请联系发给你准入码的人。'],
  invite_expired_linked: [410, '准入码已过期，不能再用。到调查页「查看申请」，用申请邮箱验证后可以换新码，不用重填调查。'],
  relay_full: [409, '中转已满，这次没有用掉准入码。你已排队，轮到你时会发邮件。'],
  relay_waiting: [409, '中转的空位正留给排在前面的人。这次没有用掉准入码。你已排队，轮到你时会发邮件。'],
  relay_full_manual: [409, '中转已满，这次没有用掉准入码。请联系发给你准入码的人核对。'],
  relay_checking: [503, '暂时无法核对中转名额。这次没有用掉准入码，请稍后再试。'],
  invite_used: [409, '准入码已用。请先查看本机状态，未确认请联系维护者，不要重试。'],
  invite_revoked: [410, '准入码已撤销。请先查看本机状态，未确认请联系维护者，不要重试。'],
  already_joined: [409, '这台 Mac 已有登记，请查看中转状态。'],
  rate_limited: [429, '尝试次数过多，请稍后再试。'],
  relay_unreachable: [503, '未能连接中转，准入码尚未发送。请检查网络后再试。'],
  relay_unavailable: [503, '中转暂时无法接受加入请求，请稍后再试。'],
  relay_state_error: [503, '无法使用本机中转配置，请检查主机状态和存储权限。'],
  join_unknown: [502, '加入结果未确认，准入码可能已用。请先检查本机状态，不要重试。仍未确认请联系 vibench-support@intake.llc，不要发送准入码。'],
};

export function joinFailure(code: RelayJoinErrorCode): AppError {
  const [status, message] = errors[code];
  return new AppError(status, code, message);
}

// Never expose a socket, filesystem or hook exception. Unrecognised failures may be after commit.
export function joinError(error: unknown): AppError {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'invite_invalid':
    case 'invite_expired':
    case 'invite_expired_linked':
    case 'relay_full':
    case 'relay_waiting':
    case 'relay_full_manual':
    case 'relay_checking':
    case 'invite_used':
    case 'invite_revoked':
    case 'already_joined':
    case 'rate_limited':
    case 'relay_unreachable':
      return joinFailure(code);
    case 'capacity':
    case 'service_unavailable':
    case 'unsupported_relay_protocol':
    case 'closing':
      return joinFailure('relay_unavailable');
    case 'configuration_error':
    case 'state_busy':
    case 'state_error':
      return joinFailure('relay_state_error');
    default:
      return joinFailure('join_unknown');
  }
}

export function checkJoinOrigin(request: Request): void {
  const h = request.headers;
  const origin = h.get('origin');
  if (
    !origin ||
    origin !== webRequestOrigin(request) ||
    tunnelContextOf(request) ||
    h.has('authorization') ||
    h.has('x-vibench-session') ||
    (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin')
  )
    throw joinFailure('relay_join_forbidden');
}

/** One sliding window for this host, across logins. Keep only timestamps. */
export function createJoinLimit(now: () => Date) {
  let attempts: number[] = [];
  return () => {
    const time = now().getTime();
    attempts = attempts.filter((at) => time - at < 60_000);
    if (attempts.length >= 5) throw joinFailure('rate_limited');
    attempts.push(time);
  };
}
