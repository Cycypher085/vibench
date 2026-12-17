import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@vibench/test-kit';
import { z } from 'zod';
import { clientMessages, serverMessages } from '../fixtures/relay.ts';
import { relayClientSchema, relayServerSchema, relayFirstSchema, relayControlSchema, relayErrorCodes, relayCloseCodes, parseRelayText, relayWireSchema } from '../src/relay.ts';

describe('relay wire contract', () => {
  it.each(clientMessages)('accepts client $kind fixture', message => expect(relayClientSchema.parse(message)).toEqual(message));
  it.each(serverMessages)('accepts server $kind fixture', message => expect(relayServerSchema.parse(message)).toEqual(message));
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
  it('generated schema stays in sync', () => {
    expect(JSON.parse(readFileSync(new URL('../schema/relay.schema.json', import.meta.url), 'utf8'))).toEqual(z.toJSONSchema(relayWireSchema));
  });
});
