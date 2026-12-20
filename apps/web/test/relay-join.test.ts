import { expect, it } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import { RELAY_PROTOCOL, relayFirstSchema } from '@vibench/connection/relay';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { joinFailure, validRelayCode } from '../src/lib/pairing/relay-join.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { world } from '../src/storybook/fixtures.ts';

it('区分未发出与可能已兑换，未知错误也只读状态，不展示原文', () => {
  for (const code of ['join_unknown', 'invite_used', 'invite_revoked', 'already_joined', 'network_error']) {
    const failure = joinFailure(new ApiError(502, code, 'sensitive'));
    expect(failure.check).toBe(true);
    expect(failure.text).not.toContain('sensitive');
  }
  expect(joinFailure(new Error('sensitive')).check).toBe(true);
  expect(joinFailure(new ApiError(503, 'relay_unreachable', '')).check).toBe(false);
  expect(joinFailure(new ApiError(410, 'invite_expired', '')).text).toContain('重新申请');
});

it('只提交一枚完整准入码，格式和中转的 join 消息一致', () => {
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
  };
  await expect(api.relayJoin(input)).rejects.toMatchObject({ status: 403, code: 'relay_join_forbidden' });
});
