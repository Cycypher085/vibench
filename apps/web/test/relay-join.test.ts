import { expect, it } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import { RELAY_PROTOCOL, relayFirstSchema } from '@vibench/connection/relay';
import { invalidInvites, validInvites } from '../../../packages/connection/fixtures/relay.ts';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { joinFailure, validRelayCode } from '../src/lib/pairing/relay-join.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { world } from '../src/storybook/fixtures.ts';

it('区分未发出与可能已兑换，未知错误也先读状态，不展示原文', () => {
  for (const code of ['join_unknown', 'invite_used', 'invite_revoked', 'already_joined', 'network_error']) {
    const failure = joinFailure(new ApiError(502, code, 'sensitive'));
    expect(failure.check).toBe(true);
    expect(failure.text).not.toContain('sensitive');
  }
  expect(joinFailure(new Error('sensitive')).check).toBe(true);
  expect(joinFailure(new ApiError(503, 'relay_unreachable', '')).check).toBe(false);
  expect(joinFailure(new ApiError(410, 'invite_expired', '')).text).toBe('准入码已过期，请联系发给你准入码的人。');
});

// The relay's refusals, as the page words them: which ones leave a queued application to look up, which never promise
// an email, and that none of them reads the status (the code was not consumed) or retries by itself.
it.each([
  ['relay_full', '中转已满，这次没有用掉准入码。你已排队，轮到你时会发邮件。', true],
  ['relay_waiting', '中转的空位正留给排在前面的人。这次没有用掉准入码。你已排队，轮到你时会发邮件。', true],
  ['invite_expired_linked', '准入码已过期，不能再用。到调查页「查看申请」，用申请邮箱验证后可以换新码，不用重填调查。', true],
  ['relay_full_manual', '中转已满，这次没有用掉准入码。请联系发给你准入码的人核对。', false],
  ['invite_expired', '准入码已过期，请联系发给你准入码的人。', false],
  ['relay_checking', '暂时无法核对中转名额。这次没有用掉准入码，请稍后再试。', false],
  ['relay_unreachable', '未能连接中转，准入码尚未发送。请检查网络后再试。', false],
])('%s 的提示，查看申请=%s', (code, text, lookup) => {
  const failure = joinFailure(new ApiError(409, code, 'sensitive'));
  expect(failure).toEqual({ text, check: false, retry: false, lookup });
});

it('未确认可再提交，已使用只允许原机', () => {
  const failure = joinFailure(new ApiError(502, 'join_unknown', 'sensitive'));
  expect(failure).toEqual({ text: '加入结果未确认。请再提交一次同一枚准入码。', check: true, retry: true, lookup: false });
  expect(joinFailure(new ApiError(409, 'invite_used', '')).text).toBe('这枚准入码已用过，中转没有认出这台 Mac。只有当初用它加入的那台 Mac 可以再用。');
  expect(joinFailure(new ApiError(409, 'relay_future_code', '')).check).toBe(true);
});

it('只提交一枚完整准入码，格式和中转的 join 消息一致', async () => {
  for (const invite of [...invalidInvites, ...validInvites]) {
    const valid = validInvites.includes(invite);
    expect(validRelayCode(invite)).toBe(valid);
    const { api } = new FakeServer(world({ relayStatus: { membership: 'unjoined' } }));
    const join = api.relayJoin({ code: invite });
    if (valid) await expect(join).resolves.toMatchObject({ membership: 'joined' });
    else await expect(join).rejects.toMatchObject({ status: 400, code: 'invite_invalid' });
  }
  const letters = fc.constantFrom(...'abZ18_-');
  const code = fc.array(letters, { minLength: 42, maxLength: 44 }).map((chars) => 'ri_' + chars.join(''));
  fc.assert(
    fc.property(fc.oneof(code, fc.string()), (invite) => {
      const message = { kind: 'join', relayProtocol: RELAY_PROTOCOL, invite };
      expect(validRelayCode(invite)).toBe(relayFirstSchema.safeParse(message).success);
    }),
  );
  expect(validRelayCode('请复制整行 ri_' + 'a'.repeat(43))).toBe(false);
});

// Same requests and responses as apps/server/test/relay-web-join.test.ts.
it('假主机只接受本机一次登记，结果和重新读取的状态一致，不保留准入码', async () => {
  const server = new FakeServer(world({ relayStatus: { membership: 'unjoined' } }));
  const input = { code: 'ri_' + 'C'.repeat(43) };
  const { api } = server;
  await expect(api.relayStatus()).resolves.toMatchObject({ host: { id: null }, pairing: { reason: 'relay_unjoined' } });
  await expect(api.relayJoin({ code: input.code.slice(1) })).rejects.toMatchObject({
    status: 400,
    code: 'invite_invalid',
  });
  const status = await api.relayJoin(input);
  expect(status).toMatchObject({ membership: 'joined', enabled: true, pairing: { available: true, reason: null } });
  expect(await api.relayStatus()).toEqual(status);
  await expect(api.relayJoin(input)).rejects.toMatchObject({ status: 409, code: 'already_joined' });
  expect(JSON.stringify(server.world)).not.toContain(input.code);
  server.world.authMethods = {
    ingress: 'tunnel',
    password: false,
    passkey: true,
    webOrigin: 'https://app.vibench.dev',
    accountMissing: false,
  };
  await expect(api.relayJoin(input)).rejects.toMatchObject({ status: 403, code: 'relay_join_forbidden' });
});

it('入口拒绝与加入专用拒绝给出不同的地址和登录指引，不泄漏原文', () => {
  const failure = joinFailure(new ApiError(403, 'web_host_forbidden', 'private'));
  expect(failure.check).toBe(false);
  expect(failure.text).toContain('地址');
  expect(failure.text).not.toContain('private');
  expect(joinFailure(new ApiError(403, 'relay_join_forbidden', '')).text).toContain('密码');
});
