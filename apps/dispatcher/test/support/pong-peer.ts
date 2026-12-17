// A real HTTP upgrade + raw RFC 6455 peer. Unlike Bun.serve it can withhold pong.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import { fixture } from './fixtures.ts';

export async function pongPeer() {
  const sockets = new Set<Duplex>();
  const peer = { pong: true, connections: 0, pings: 0, pongs: 0 };
  const server = createServer();
  server.on('upgrade', (request, socket) => {
    const key = request.headers['sec-websocket-key']!;
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    peer.connections++;
    socket.on('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 2) {
        const opcode = buffer[0]! & 15;
        const shortLength = buffer[1]! & 127;
        const offset = shortLength === 126 ? 4 : shortLength === 127 ? 10 : 2;
        if (buffer.length < offset + 4) return;
        const length = shortLength === 126 ? buffer.readUInt16BE(2) : shortLength === 127 ? Number(buffer.readBigUInt64BE(2)) : shortLength;
        if (buffer.length < offset + 4 + length) return;
        const mask = buffer.subarray(offset, offset + 4);
        const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
        for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i % 4]!;
        buffer = buffer.subarray(offset + 4 + length);
        if (opcode === 1) {
          const message = JSON.parse(payload.toString());
          if (message.kind === 'hello') sendFrame(socket, 1, Buffer.from(JSON.stringify({ kind: 'welcome', protocolVersion: PROTOCOL_VERSION, serverTime: new Date().toISOString(), sessions: [], sync: [], sessionsConfig: fixture('welcome').sessionsConfig })));
        }
        if (opcode === 9) {
          peer.pings++;
          if (peer.pong) { sendFrame(socket, 10, payload); peer.pongs++; }
        }
        if (opcode === 8) socket.end();
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return Object.assign(peer, {
    url: `ws://127.0.0.1:${address.port}`,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  });
}

function sendFrame(socket: Duplex, opcode: number, payload: Buffer) {
  if (payload.length > 0xffff) throw new Error('test peer only sends control and welcome frames');
  // A welcome is longer than the 125 bytes the one-byte length can say.
  const header = payload.length <= 125 ? [128 | opcode, payload.length] : [128 | opcode, 126, payload.length >> 8, payload.length & 255];
  socket.write(Buffer.concat([Buffer.from(header), payload]));
}
