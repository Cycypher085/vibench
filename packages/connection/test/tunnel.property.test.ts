import { describe, expect, it } from '@vibench/test-kit';
import { fc } from './support/property.ts';
import { TUNNEL_LIMITS, TUNNEL_METHODS, type TunnelMetadata, decodeFrame, encodeFrame } from '../src/tunnel.ts';

// Property tests of the tunnel frame codec: what is encoded decodes to the same frame, and bytes
// from the other side either decode to a frame or fail as invalid_frame, never in another way.
// The fixed examples and the refused metadata are in tunnel.test.ts.

const id = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
const version = fc.integer({ min: 1, max: 1000 });
const direction = fc.constantFrom('request' as const, 'response' as const);
const headerName = fc.stringMatching(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,20}$/);
const headerValue = fc.string({ unit: 'binary', maxLength: 40 }).filter((value) => !/[\r\n\0]/.test(value));
// Kept well under the metadata limit: a frame whose JSON is over it is refused by design.
const headers = fc.array(fc.tuple(headerName, headerValue), { maxLength: 8 });
const nonce = fc.stringMatching(/^[\x21-\x7e]{1,64}$/);

const metadata: fc.Arbitrary<TunnelMetadata> = fc.oneof(
  fc.record({
    kind: fc.constant('request' as const),
    id,
    method: fc.constantFrom(...TUNNEL_METHODS),
    path: fc.string({ unit: 'binary', maxLength: 200 }),
    headers,
    apiVersion: version,
    tunnelVersion: version,
  }),
  fc.record({
    kind: fc.constant('response' as const),
    id,
    status: fc.integer({ min: 200, max: 599 }),
    headers,
    apiVersion: version,
    tunnelVersion: version,
  }),
  fc.record({ kind: fc.constant('end' as const), id, direction }),
  fc.record({
    kind: fc.constant('credit' as const),
    id,
    direction,
    bytes: fc.integer({ min: 1, max: TUNNEL_LIMITS.credit }),
  }),
  fc.record({
    kind: fc.constant('cancel' as const),
    id,
    reason: fc.constantFrom('aborted' as const, 'limit' as const, 'timeout' as const),
  }),
  fc.record({
    kind: fc.constant('error' as const),
    id,
    code: fc.constantFrom(
      'route_not_allowed' as const,
      'request_limit' as const,
      'timeout' as const,
      'internal_error' as const,
    ),
  }),
  fc.record({ kind: fc.constant('ping' as const), nonce }),
  fc.record({ kind: fc.constant('pong' as const), nonce }),
);

/** A frame of any kind: a body frame carries exactly `size` bytes, the others none. */
const frame: fc.Arbitrary<{ metadata: TunnelMetadata; body: Uint8Array }> = fc.oneof(
  metadata.map((value) => ({ metadata: value, body: new Uint8Array() })),
  fc.tuple(id, direction, fc.uint8Array({ minLength: 1, maxLength: 2048 })).map(([frameId, way, body]) => ({
    metadata: { kind: 'body' as const, id: frameId, direction: way, size: body.byteLength },
    body,
  })),
);

function decodeOrInvalid(bytes: Uint8Array) {
  try {
    return decodeFrame(bytes);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('invalid_frame');
    return null;
  }
}

describe('隧道帧编解码的性质', () => {
  it('编码后解码得到同一帧', () => {
    fc.assert(
      fc.property(frame, ({ metadata: value, body }) => {
        const decoded = decodeFrame(encodeFrame(value, body));
        expect(decoded.metadata).toEqual(value);
        expect(Array.from(decoded.body)).toEqual(Array.from(body));
      }),
    );
  });

  it('帧在一块更大的缓冲区中间时，解码结果一样', () => {
    fc.assert(
      fc.property(
        frame,
        fc.uint8Array({ maxLength: 16 }),
        fc.uint8Array({ maxLength: 16 }),
        ({ metadata: value, body }, before, after) => {
          const encoded = encodeFrame(value, body);
          const buffer = new Uint8Array(before.byteLength + encoded.byteLength + after.byteLength);
          buffer.set(before, 0);
          buffer.set(encoded, before.byteLength);
          buffer.set(after, before.byteLength + encoded.byteLength);
          const decoded = decodeFrame(buffer.subarray(before.byteLength, before.byteLength + encoded.byteLength));
          expect(decoded.metadata).toEqual(value);
          expect(Array.from(decoded.body)).toEqual(Array.from(body));
        },
      ),
    );
  });

  it('任意字节、坏了一处的帧：要么 invalid_frame，要么是一帧，再编码解码不变', () => {
    const encoded = frame.map(({ metadata: value, body }) => encodeFrame(value, body).slice());
    // One valid frame, damaged the three ways a record can be: a byte changed, cut short, bytes added.
    const damaged = fc.oneof(
      fc.tuple(encoded, fc.nat(), fc.integer({ min: 1, max: 255 })).map(([bytes, at, flip]) => {
        bytes[at % bytes.byteLength]! ^= flip;
        return bytes;
      }),
      fc.tuple(encoded, fc.nat()).map(([bytes, at]) => bytes.subarray(0, at % bytes.byteLength)),
      fc.tuple(encoded, fc.uint8Array({ minLength: 1, maxLength: 8 })).map(([bytes, extra]) => {
        const longer = new Uint8Array(bytes.byteLength + extra.byteLength);
        longer.set(bytes, 0);
        longer.set(extra, bytes.byteLength);
        return longer;
      }),
    );
    fc.assert(
      fc.property(fc.oneof(fc.uint8Array({ maxLength: 300 }), damaged), (bytes) => {
        const decoded = decodeOrInvalid(bytes);
        if (!decoded) return;
        const again = decodeFrame(encodeFrame(decoded.metadata, decoded.body));
        expect(again.metadata).toEqual(decoded.metadata);
        expect(Array.from(again.body)).toEqual(Array.from(decoded.body));
      }),
    );
  });

  it('长度不对的帧一律拒绝：body 帧多一个或少一个字节，别的帧带上字节', () => {
    fc.assert(
      fc.property(frame, fc.boolean(), ({ metadata: value, body }, longer) => {
        const bytes = encodeFrame(value, body);
        const wrong = new Uint8Array(bytes.byteLength + 1);
        wrong.set(bytes, 0);
        const sent = longer || body.byteLength === 0 ? wrong : bytes.subarray(0, bytes.byteLength - 1);
        expect(() => decodeFrame(sent)).toThrow('invalid_frame');
      }),
    );
  });
});
