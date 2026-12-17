import { expect, test } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import { isCheckUnanswered, isDeliveryUnknown, isStartDeliveryUnknown, submitFailure } from '../src/lib/delivery.ts';

for (const code of ['send_unknown', 'command_timeout', 'dispatcher_disconnected']) {
  test(`${code} means delivery is unknown`, () => {
    expect(isDeliveryUnknown(new ApiError(422, code, 'raw'))).toBe(true);
  });
}
for (const error of [new ApiError(404, 'session_not_found', 'gone'), new Error('send_unknown'), { code: 'send_unknown' }, null]) {
  test(`definite or untyped error is not delivery unknown: ${String(error)}`, () => {
    expect(isDeliveryUnknown(error)).toBe(false);
  });
}

// KI-132: a resume carrying a message answers 2xx with startError when the start went out and its outcome did
// not come back; the message in the timeline is then unknown (Server failureDelivery), and so is the notice.
for (const code of ['send_unknown', 'command_timeout', 'dispatcher_disconnected']) {
  test(`a start that answered ${code} delivered its message or not, nobody knows`, () => {
    expect(isStartDeliveryUnknown({ code })).toBe(true);
  });
}
test('no startError, or one that failed for sure, is not delivery unknown', () => {
  expect(isStartDeliveryUnknown(null)).toBe(false);
  for (const code of ['agent_check_unanswered', 'dispatcher_offline', 'session_start_failed', 'claude_api_key_missing', 'internal_error'])
    expect(isStartDeliveryUnknown({ code }), code).toBe(false);
});

// KI-122: the check of the device's agent before resuming the session got no answer, and nothing went out.
const unanswered = new ApiError(503, 'agent_check_unanswered', '检查设备上的 Agent 时没有得到答复，什么都没有发出去', '等待 Dispatcher 答复超时');

test('agent_check_unanswered: nothing went out, not a delivery whose outcome is unknown', () => {
  expect(isDeliveryUnknown(unanswered)).toBe(false);
  expect(isCheckUnanswered(unanswered)).toBe(true);
  for (const error of [new ApiError(504, 'command_timeout', 'raw'), new Error('agent_check_unanswered'), { code: 'agent_check_unanswered' }, null])
    expect(isCheckUnanswered(error)).toBe(false);
});

test('a submission refused that way says it did not go out, and why before what stays; any other failure keeps its title', () => {
  const unsent = { title: '没有发出去', reason: '检查设备上的 Agent 时没有得到答复。' };
  expect(submitFailure(unanswered, '提交失败')).toEqual(unsent);
  expect(submitFailure(unanswered, '没有发出去')).toEqual(unsent);
  expect(submitFailure(new ApiError(502, 'internal_error', 'answer failed'), '提交失败')).toEqual({ title: '提交失败', reason: '' });
});
