import { on, once } from 'node:events';
import { createInitiator } from '@vibench/noise';
import {
  decodeDiscovery,
  decodeFrame,
  encodeDiscovery,
  encodeFrame,
  TUNNEL_LIMITS,
  type TunnelMetadata,
  type TunnelRequest,
} from '@vibench/connection/tunnel';
import type { VersionInfo } from '@vibench/http';
import { expect } from '@vibench/test-kit';
import type WebSocket from 'ws-npm';

/** A device after the WS connection or relay pairing. Consume each record exactly once, in wire order. */
export async function noiseDevice(ws: WebSocket, pin: string, versions: VersionInfo) {
  const messages = on(ws, 'message', { close: ['close'] });
  const closed = once(ws, 'close');
  const receive = async (): Promise<Buffer> => {
    const { value, done } = await messages.next();
    if (done) throw Error('device closed before response');
    const [record, binary] = value;
    expect(binary).toBe(true);
    return record as Buffer;
  };
  const initiator = createInitiator(Buffer.from(pin, 'base64url'));
  ws.once('close', () => initiator.destroy());
  ws.send(initiator.start());
  const transport = initiator.finish(await receive());
  expect(decodeDiscovery(transport.open(await receive()))).toEqual(versions);
  ws.send(transport.seal(encodeDiscovery(versions)));
  const send = (metadata: TunnelMetadata, body?: Buffer) => ws.send(transport.seal(encodeFrame(metadata, body)));
  const cookies = new Map<string, string>();
  let nextId = 0;

  async function request(path: string, method: TunnelRequest['method'] = 'GET', body?: unknown) {
    const id = ++nextId;
    const headers: [string, string][] = [];
    if (cookies.size) headers.push(['cookie', [...cookies].map(([name, value]) => name + '=' + value).join('; ')]);
    const upload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    if (upload) headers.push(['content-type', 'application/json'], ['content-length', String(upload.byteLength)]);
    send({
      kind: 'request',
      id,
      method,
      path,
      headers,
      apiVersion: versions.apiVersion,
      tunnelVersion: versions.tunnelVersion,
    });
    send({ kind: 'credit', id, direction: 'response', bytes: TUNNEL_LIMITS.credit });
    if (!upload) send({ kind: 'end', id, direction: 'request' });
    const chunks: Buffer[] = [];
    let status = 0;
    let offset = 0;
    for (;;) {
      const frame = decodeFrame(transport.open(await receive()));
      const m = frame.metadata;
      if (m.kind === 'ping') {
        send({ kind: 'pong', nonce: m.nonce });
        continue;
      }
      if (!('id' in m) || m.id !== id) continue;
      if (m.kind === 'error') throw Error(m.code);
      if (m.kind === 'credit' && upload && offset < upload.length) {
        const part = upload.subarray(offset, offset + m.bytes);
        send({ kind: 'body', id, size: part.length, direction: 'request' }, part);
        offset += part.length;
        if (offset === upload.length) send({ kind: 'end', id, direction: 'request' });
      }
      if (m.kind === 'response') {
        status = m.status;
        for (const [name, value] of m.headers) {
          if (name !== 'set-cookie') continue;
          const [key, token] = value.split(';')[0]!.split('=');
          if (token) cookies.set(key!, token);
          else cookies.delete(key!);
        }
      }
      if (m.kind === 'body') {
        chunks.push(Buffer.from(frame.body));
        if (path === '/api/stream' && Buffer.concat(chunks).includes('\n\n')) {
          const ready = JSON.parse(
            Buffer.concat(chunks)
              .toString()
              .split('\n\n')[0]!
              .replace(/^data: /, ''),
          );
          expect(ready).toMatchObject({ type: 'ready', streamId: expect.any(String) });
          send({ kind: 'cancel', id, reason: 'aborted' });
          return { status, body: { ...ready, streamId: '<stream id>' } };
        }
      }
      if (m.kind === 'end') {
        const text = Buffer.concat(chunks).toString();
        return { status, body: text ? JSON.parse(text) : null };
      }
    }
  }
  return { request, closed, close: () => ws.terminate() };
}
