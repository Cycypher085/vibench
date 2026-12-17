import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@vibench/test-kit';
import { z } from 'zod';
import { invalidTunnelMetadata, invalidTunnelRecords, tunnelFixtures } from '../fixtures/tunnel.ts';
import {
  decodeDiscovery,
  decodeFrame,
  encodeDiscovery,
  encodeFrame,
  TUNNEL_LIMITS,
  tunnelMetadataSchema,
} from '../src/tunnel.ts';

const encoder = new TextEncoder();
const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
const record = (json: string, body = new Uint8Array()) => {
  const metadata = encoder.encode(json);
  const out = new Uint8Array(4 + metadata.length + body.length);
  new DataView(out.buffer).setUint32(0, metadata.length);
  out.set(metadata, 4);
  out.set(body, 4 + metadata.length);
  return out;
};

describe('tunnel frame codec', () => {
  it.each(tunnelFixtures)('roundtrips $kind', (fixture) => {
    const body = fixture.kind === 'body' ? new Uint8Array([0, 255, 127]) : undefined;
    const frame = decodeFrame(encodeFrame(fixture, body));
    expect(frame.metadata).toEqual(fixture);
    expect(frame.body).toEqual(body ?? new Uint8Array());
  });

  it.each(invalidTunnelMetadata)('refuses $name in both directions', ({ value }) => {
    expect(() => encodeFrame(value)).toThrow('invalid_frame');
    expect(() => decodeFrame(record(JSON.stringify(value)))).toThrow('invalid_frame');
  });

  it.each(invalidTunnelRecords)('refuses record: $name', ({ bytes }) => {
    const data = Array.isArray(bytes) ? new Uint8Array(bytes) : new Uint8Array(bytes.length).fill(bytes.fill);
    expect(() => decodeFrame(data)).toThrow('invalid_frame');
  });

  it('body bytes must match size exactly and only body frames carry bytes', () => {
    const body = tunnelFixtures[2];
    expect(() => encodeFrame(body)).toThrow('invalid_frame');
    expect(() => encodeFrame(body, new Uint8Array(4))).toThrow('invalid_frame');
    expect(() => encodeFrame(tunnelFixtures[0], new Uint8Array(1))).toThrow('invalid_frame');
    expect(() => decodeFrame(record(JSON.stringify(body), new Uint8Array(2)))).toThrow('invalid_frame');
    expect(() => decodeFrame(record(JSON.stringify(tunnelFixtures[3]), new Uint8Array(1)))).toThrow('invalid_frame');
  });

  it('limits count bytes: multi-byte paths, a full body and the 8 KiB metadata edge', () => {
    const path = '/api/' + 'é'.repeat(2045);
    expect(encoder.encode(path).length).toBe(4095);
    expect(decodeFrame(encodeFrame({ ...tunnelFixtures[0], path })).metadata).toMatchObject({ path });
    const full = new Uint8Array(TUNNEL_LIMITS.body).fill(7);
    expect(
      decodeFrame(encodeFrame({ kind: 'body', id: 9, direction: 'request', size: full.length }, full)).body,
    ).toEqual(full);
    const header = (length: number) => ({ ...tunnelFixtures[0], headers: [['x-pad', 'a'.repeat(length)]] });
    const base = encoder.encode(JSON.stringify(header(0))).length;
    expect(() => encodeFrame(header(TUNNEL_LIMITS.metadata - base))).not.toThrow();
    expect(() => encodeFrame(header(TUNNEL_LIMITS.metadata - base + 1))).toThrow('invalid_frame');
  });

  it('keeps multiple Set-Cookie headers as separate pairs', () => {
    const frame = decodeFrame(encodeFrame(tunnelFixtures[1]));
    expect(
      frame.metadata.kind === 'response' && frame.metadata.headers.filter(([name]) => name === 'set-cookie'),
    ).toHaveLength(2);
  });

  it('generated schema stays in sync', () => {
    expect(JSON.parse(readFileSync(new URL('../schema/tunnel.schema.json', import.meta.url), 'utf8'))).toEqual(
      z.toJSONSchema(tunnelMetadataSchema),
    );
  });
});

describe('versions discovery record', () => {
  it('is strict, bounded and separate from the business codec', () => {
    expect(decodeDiscovery(encodeDiscovery(versions))).toEqual(versions);
    expect(new TextDecoder().decode(encodeDiscovery(versions))).toBe(JSON.stringify({ kind: 'versions', versions }));
    for (const text of [
      '{"kind":"versions","versions":{}}',
      '[]',
      'null',
      '{secret',
      `{"kind":"versions","versions":${JSON.stringify(versions)},"extra":1}`,
      `{"kind":"other","versions":${JSON.stringify(versions)}}`,
      ' '.repeat(1025),
    ]) {
      expect(() => decodeDiscovery(encoder.encode(text))).toThrow('invalid_discovery');
    }
    expect(() => decodeDiscovery(new Uint8Array([0xc3, 0x28]))).toThrow('invalid_discovery');
    expect(() => decodeFrame(encodeDiscovery(versions))).toThrow('invalid_frame');
  });

  it('parses an unknown future business version so mismatch can be reported', () => {
    const future = { ...versions, apiVersion: 99, tunnelVersion: 7 };
    expect(decodeDiscovery(encodeDiscovery(future))).toEqual(future);
  });
});
