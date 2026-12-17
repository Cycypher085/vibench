/** One valid example of every tunnel v1 metadata kind. Body frames carry `size` raw bytes after the metadata. */
export const tunnelFixtures = [
  {
    kind: 'request',
    id: 1,
    method: 'POST',
    path: '/api/projects?q=%E4%B8%AD%E6%96%87',
    headers: [['content-type', 'application/json']],
    apiVersion: 1,
    tunnelVersion: 1,
  },
  {
    kind: 'response',
    id: 1,
    status: 206,
    headers: [
      ['set-cookie', 'vibench_session=one; Path=/'],
      ['set-cookie', 'vibench_preauth_login=two; Path=/api/auth/passkey'],
    ],
    apiVersion: 1,
    tunnelVersion: 1,
  },
  { kind: 'body', id: 1, direction: 'response', size: 3 },
  { kind: 'end', id: 1, direction: 'request' },
  { kind: 'credit', id: 1, direction: 'response', bytes: 262144 },
  { kind: 'cancel', id: 1, reason: 'aborted' },
  { kind: 'error', id: 1, code: 'route_not_allowed' },
  { kind: 'ping', nonce: 'a' },
  { kind: 'pong', nonce: 'a' },
] as const;

const [request, response, , , credit] = tunnelFixtures;

/** Metadata every implementation must refuse; the tunnel closes on any of them. */
export const invalidTunnelMetadata: { name: string; value: unknown }[] = [
  { name: 'zero id', value: { ...request, id: 0 } },
  { name: 'unsafe id', value: { ...request, id: 2 ** 53 } },
  { name: 'unknown field', value: { ...request, extra: true } },
  { name: 'unknown kind', value: { kind: 'push', id: 1 } },
  { name: 'unknown method', value: { ...request, method: 'CONNECT' } },
  { name: 'path over 4096 UTF-8 bytes', value: { ...request, path: '/api/' + 'é'.repeat(2046) } },
  { name: 'header name not a token', value: { ...request, headers: [['bad name', 'x']] } },
  { name: 'header value with CR/LF', value: { ...request, headers: [['x', 'a\r\nb']] } },
  { name: 'header value with NUL', value: { ...request, headers: [['x', 'a\0b']] } },
  { name: '65 headers', value: { ...request, headers: Array.from({ length: 65 }, () => ['accept', '*/*']) } },
  { name: 'informational status', value: { ...response, status: 101 } },
  { name: 'status 600', value: { ...response, status: 600 } },
  { name: 'credit over 256 KiB', value: { ...credit, bytes: 262145 } },
  { name: 'zero credit', value: { ...credit, bytes: 0 } },
  { name: 'body over 32 KiB', value: { kind: 'body', id: 1, direction: 'response', size: 32769 } },
  { name: 'unknown direction', value: { kind: 'end', id: 1, direction: 'both' } },
  { name: 'unknown cancel reason', value: { kind: 'cancel', id: 1, reason: 'rollback' } },
  { name: 'unknown error code', value: { kind: 'error', id: 1, code: 'forbidden' } },
  { name: 'non-ASCII nonce', value: { kind: 'ping', nonce: '中文' } },
  { name: 'empty nonce', value: { kind: 'ping', nonce: '' } },
  { name: 'nonce over 64', value: { kind: 'ping', nonce: 'x'.repeat(65) } },
  { name: 'version zero', value: { ...request, apiVersion: 0 } },
];

/** Whole records (after Noise open) every decoder must refuse before allocating or parsing more. */
export const invalidTunnelRecords: { name: string; bytes: number[] | { fill: number; length: number } }[] = [
  { name: 'empty', bytes: [] },
  { name: 'short length prefix', bytes: [0, 0, 0] },
  { name: 'metadata length beyond record', bytes: [0, 0, 0, 9, 123, 125] },
  { name: 'metadata length 4 GiB', bytes: [255, 255, 255, 255] },
  { name: 'metadata length over 8 KiB', bytes: [0, 0, 32, 1] },
  { name: 'record over 48 KiB', bytes: { fill: 0, length: 49153 } },
  { name: 'invalid UTF-8 metadata', bytes: [0, 0, 0, 2, 0xc3, 0x28] },
  { name: 'metadata not JSON', bytes: [0, 0, 0, 1, 123] },
  { name: 'metadata is an array', bytes: [0, 0, 0, 2, 91, 93] },
];
