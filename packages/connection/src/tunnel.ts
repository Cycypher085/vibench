import { z } from 'zod';
import type { VersionInfo } from '@vibench/http';
import { parseVersionInfo } from './version.ts';

/**
 * Tunnel frame v1, carried as Noise plaintext after the fixed discovery record.
 * Layout: uint32 BE metadata byte length, UTF-8 JSON metadata, then raw bytes (body frames only).
 * Byte limits, not character limits. Anything that changes the wire or its meaning bumps TUNNEL_VERSION.
 */
export const TUNNEL_LIMITS = {
  metadata: 8192,
  record: 49152,
  body: 32768,
  credit: 262144,
  streams: 16,
  sse: 2,
  queue: 4194304,
  controlReserve: 65536,
  discovery: 1024,
  headers: 64,
  path: 4096,
  nonce: 64,
  tombstones: 256,
  tombstoneMs: 30000,
  pingMs: 20000,
  pongTimeoutMs: 60000,
} as const;
export const TUNNEL_LAYOUT = 'u32be-metadata-length|utf8-json-metadata|body-bytes';
export const TUNNEL_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const id = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const direction = z.enum(['request', 'response']);
const headers = z
  .array(z.tuple([z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/), z.string().regex(/^[^\r\n\0]*$/)]))
  .max(TUNNEL_LIMITS.headers);
const nonce = z.string().regex(/^[\x21-\x7e]{1,64}$/);
const path = z
  .string()
  .max(TUNNEL_LIMITS.path)
  .refine((value) => encoder.encode(value).byteLength <= TUNNEL_LIMITS.path);

export const tunnelMetadataSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('request'),
    id,
    method: z.enum(TUNNEL_METHODS),
    path,
    headers,
    apiVersion: version,
    tunnelVersion: version,
  }),
  z.strictObject({
    kind: z.literal('response'),
    id,
    status: z.number().int().min(200).max(599),
    headers,
    apiVersion: version,
    tunnelVersion: version,
  }),
  z.strictObject({ kind: z.literal('body'), id, direction, size: z.number().int().min(1).max(TUNNEL_LIMITS.body) }),
  z.strictObject({ kind: z.literal('end'), id, direction }),
  z.strictObject({
    kind: z.literal('credit'),
    id,
    direction,
    bytes: z.number().int().min(1).max(TUNNEL_LIMITS.credit),
  }),
  z.strictObject({ kind: z.literal('cancel'), id, reason: z.enum(['aborted', 'limit', 'timeout']) }),
  z.strictObject({
    kind: z.literal('error'),
    id,
    code: z.enum(['route_not_allowed', 'request_limit', 'timeout', 'internal_error']),
  }),
  z.strictObject({ kind: z.literal('ping'), nonce }),
  z.strictObject({ kind: z.literal('pong'), nonce }),
]);
export type TunnelMetadata = z.infer<typeof tunnelMetadataSchema>;
export type TunnelRequest = Extract<TunnelMetadata, { kind: 'request' }>;
export type TunnelErrorCode = Extract<TunnelMetadata, { kind: 'error' }>['code'];
export interface TunnelFrame {
  metadata: TunnelMetadata;
  body: Uint8Array;
}

/** All codec failures throw this exact message; callers close the tunnel and never forward details. */
const invalid = () => new Error('invalid_frame');

function checkBody(metadata: TunnelMetadata, body: Uint8Array): void {
  if (body.byteLength !== (metadata.kind === 'body' ? metadata.size : 0)) throw invalid();
}

export function encodeFrame(value: unknown, body: Uint8Array = new Uint8Array()): Uint8Array {
  if (body.byteLength > TUNNEL_LIMITS.body) throw invalid();
  const result = tunnelMetadataSchema.safeParse(value);
  if (!result.success) throw invalid();
  checkBody(result.data, body);
  const json = encoder.encode(JSON.stringify(result.data));
  if (json.byteLength > TUNNEL_LIMITS.metadata) throw invalid();
  const out = new Uint8Array(4 + json.byteLength + body.byteLength);
  new DataView(out.buffer).setUint32(0, json.byteLength);
  out.set(json, 4);
  out.set(body, 4 + json.byteLength);
  return out;
}

/** Lengths are checked before decoding or copying. The returned body is a view into `bytes`. */
export function decodeFrame(bytes: Uint8Array): TunnelFrame {
  if (bytes.byteLength < 4 || bytes.byteLength > TUNNEL_LIMITS.record) throw invalid();
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (length > TUNNEL_LIMITS.metadata || length > bytes.byteLength - 4) throw invalid();
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes.subarray(4, 4 + length)));
  } catch {
    throw invalid();
  }
  const result = tunnelMetadataSchema.safeParse(value);
  if (!result.success) throw invalid();
  const body = bytes.subarray(4 + length);
  checkBody(result.data, body);
  return { metadata: result.data, body };
}

/** The first encrypted record in each direction. Fixed forever, independent of TUNNEL_VERSION. */
export function encodeDiscovery(versions: VersionInfo): Uint8Array {
  return encoder.encode(JSON.stringify({ kind: 'versions', versions: parseVersionInfo(versions) }));
}

export function decodeDiscovery(bytes: Uint8Array): VersionInfo {
  if (bytes.byteLength > TUNNEL_LIMITS.discovery) throw new Error('invalid_discovery');
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes));
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 2 ||
      !('kind' in value) ||
      value.kind !== 'versions' ||
      !('versions' in value)
    )
      throw new Error('invalid_discovery');
    return parseVersionInfo(value.versions);
  } catch {
    throw new Error('invalid_discovery');
  }
}
