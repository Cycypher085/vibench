import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@vibench/test-kit';
import { fc } from './support/property.ts';
import { z } from 'zod';
import * as stable from '../fixtures/stable-relay.ts';
import { clientMessages, invalidInvites, joinOutcomeCodes, serverMessages, validInvites, vbJoin } from '../fixtures/relay.ts';
import {
  relayClientSchema,
  relayServerSchema,
  relayFirstSchema,
  relayControlSchema,
  relayErrorCodes,
  relayCloseCodes,
  parseRelayText,
  relayWireSchema,
  RELAY_JOIN_OUTCOMES,
  RELAY_SUBPROTOCOL,
  RELAY_MACHINE_HEADER,
  isRelayMachine,
} from '../src/relay.ts';

describe('relay wire contract', () => {
  it('accepts only complete invites on join, never as a control message', () => {
    expect(relayClientSchema.parse(vbJoin)).toEqual(vbJoin);
    expect(relayControlSchema.safeParse(vbJoin).success).toBe(false);
    for (const invite of validInvites)
      expect(relayFirstSchema.parse({ ...vbJoin, invite })).toEqual({ ...vbJoin, invite });
    for (const invite of invalidInvites) expect(relayFirstSchema.safeParse({ ...vbJoin, invite }).success).toBe(false);
  });

  it('preserves every valid character and rejects substitutions outside each alphabet', () => {
    const base32 = '0123456789abcdefghjkmnpqrstvwxyz';
    const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
    const chars = (alphabet: string, length: number) =>
      fc.array(fc.constantFrom(...alphabet), { minLength: length, maxLength: length }).map((a) => a.join(''));
    const code = fc.oneof(
      fc.tuple(chars('01234567', 1), chars(base32, 25)).map(([first, tail]) => 'vb_' + first + tail),
      chars(base64, 43).map((tail) => 'ri_' + tail),
    );
    fc.assert(
      fc.property(code, fc.nat(), fc.constantFrom(...base64, ' ', '中', '', '00'), (invite, n, char) => {
        const i = 3 + (n % (invite.length - 3));
        const alphabet = invite.startsWith('ri_') ? base64 : i === 3 ? '01234567' : base32;
        const changed = invite.slice(0, i) + char + invite.slice(i + 1);
        expect(relayFirstSchema.parse({ ...vbJoin, invite })).toEqual({ ...vbJoin, invite });
        expect(relayFirstSchema.safeParse({ ...vbJoin, invite: changed }).success).toBe(
          char.length === 1 && alphabet.includes(char),
        );
      }),
    );
  });

  it.each(clientMessages)('accepts client $kind fixture', (message) =>
    expect(relayClientSchema.parse(message)).toEqual(message),
  );
  it.each(serverMessages)('accepts server $kind fixture', (message) =>
    expect(relayServerSchema.parse(message)).toEqual(message),
  );
  it('first and control messages cannot change roles', () => {
    for (const message of clientMessages.slice(0, 4)) expect(relayControlSchema.safeParse(message).success).toBe(false);
    for (const message of clientMessages.slice(4)) expect(relayFirstSchema.safeParse(message).success).toBe(false);
  });
  it('rejects unknown fields, bad versions, IDs, deep values and long strings', () => {
    for (const message of clientMessages) expect(relayClientSchema.safeParse({ ...message, extra: true }).success).toBe(false);
    expect(relayFirstSchema.safeParse({ ...clientMessages[0], relayProtocol: 2 }).success).toBe(false);
    expect(relayFirstSchema.safeParse({ ...clientMessages[1], hostId: 'chosen' }).success).toBe(false);
    expect(relayFirstSchema.safeParse({ ...clientMessages[1], versions: { nested: { nested: {} } } }).success).toBe(false);
    expect(relayControlSchema.safeParse({ kind: 'ping', nonce: 'x'.repeat(129) }).success).toBe(false);
  });
  it('distinguishes unsupported protocol and malformed JSON without reflecting input', () => {
    expect(() => parseRelayText('{secret', relayFirstSchema)).toThrow();
    expect(() => parseRelayText(JSON.stringify({ ...clientMessages[0], relayProtocol: 2 }), relayFirstSchema)).toThrow('unsupported_relay_protocol');
    expect(() => parseRelayText(' '.repeat(8193), relayFirstSchema)).toThrow();
  });
  it('every documented failure has a close code and bounded retry delay', () => {
    for (const code of relayErrorCodes) expect(relayCloseCodes[code]).toBeGreaterThanOrEqual(4000);
    for (const retryAfterMs of [0, 60001, 1.5]) expect(relayServerSchema.safeParse({ kind: 'error', code: 'capacity', retryAfterMs }).success).toBe(false);
  });
  it('has join outcomes for a full, waiting, unlinked, renewable and unchecked relay, all with close codes', () => {
    for (const code of joinOutcomeCodes) {
      expect(relayServerSchema.parse({ kind: 'error', code })).toEqual({ kind: 'error', code });
      expect(relayCloseCodes[code]).toBeGreaterThanOrEqual(4000);
    }
    expect(new Set(relayErrorCodes).size).toBe(relayErrorCodes.length);
  });
  it('the frozen stable reader rejects join outcomes, so the relay sends them only on the offer', () => {
    for (const code of joinOutcomeCodes) expect(stable.relayServerSchema.safeParse({ kind: 'error', code }).success).toBe(false);
    for (const code of ['capacity', 'service_unavailable', 'invite_expired'])
      expect(stable.relayServerSchema.safeParse({ kind: 'error', code, ...(code === 'capacity' ? { retryAfterMs: 1000 } : {}) }).success).toBe(true);
    expect(RELAY_JOIN_OUTCOMES).not.toBe(RELAY_SUBPROTOCOL);
  });
  it('a stable join that offers the outcomes reads every code the relay has', () => {
    expect(stable.RELAY_JOIN_OUTCOMES).toBe(RELAY_JOIN_OUTCOMES);
    for (const code of relayErrorCodes)
      expect(stable.relayJoinOutcomeSchema.safeParse({ kind: 'error', code }).success, code).toBe(true);
    for (const message of stable.serverMessages) stable.relayJoinOutcomeSchema.parse(message);
  });
  it('generated schema stays in sync', () => {
    expect(JSON.parse(readFileSync(new URL('../schema/relay.schema.json', import.meta.url), 'utf8'))).toEqual(z.toJSONSchema(relayWireSchema));
  });
});

it('accepts exactly 43 base64url characters as the optional WS machine header', () => {
  expect(RELAY_MACHINE_HEADER).toBe('X-Vibench-Machine');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  fc.assert(fc.property(
    fc.array(fc.constantFrom(...alphabet), { minLength: 43, maxLength: 43 }),
    fc.integer({ min: 0, max: 42 }),
    fc.constantFrom('=', '+', '/', ' ', ',', '中', '\n', '', 'aa'),
    (chars, i, invalid) => {
      expect(isRelayMachine(chars.join(''))).toBe(true);
      chars[i] = invalid;
      expect(isRelayMachine(chars.join(''))).toBe(false);
    },
  ));
  expect(isRelayMachine(undefined)).toBe(false);
  expect(isRelayMachine(['a'.repeat(43)])).toBe(false);
});
