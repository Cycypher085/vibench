// Direct-connect spike echo server (kb/plans/2026-12-04-hosted-direct-connect/direct-spike.md).
// Listens on 127.0.0.1 only; `tailscale serve --set-path=/vibench-spike` forwards to it.
// Echoes every WebSocket message with the server time and appends every event to a JSONL log,
// so results from phones arrive here without copying logs by hand.
import { appendFileSync } from 'node:fs';

const logPath = process.argv[2];
if (!logPath) throw new Error('usage: bun echo.ts <log.jsonl> [port]');
const port = Number(process.argv[3] ?? 0);

function record(event: Record<string, unknown>) {
  appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

type Data = { id: string; ua: string; path: string };
let next = 0;

const server = Bun.serve<Data>({
  hostname: '127.0.0.1',
  port,
  fetch(req, srv) {
    const url = new URL(req.url);
    const ua = req.headers.get('user-agent') ?? '';
    if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const id = `c${++next}`;
      if (srv.upgrade(req, { data: { id, ua, path: url.pathname } })) return undefined;
    }
    record({ kind: 'http', method: req.method, path: url.pathname, ua });
    return new Response('vibench-spike echo\n', { headers: { 'content-type': 'text/plain' } });
  },
  websocket: {
    open(ws) {
      record({ kind: 'open', id: ws.data.id, path: ws.data.path, ua: ws.data.ua });
    },
    message(ws, message) {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      if (text.startsWith('{"report"')) record({ kind: 'report', id: ws.data.id, body: JSON.parse(text) });
      ws.send(JSON.stringify({ echo: text, serverTime: Date.now() }));
    },
    close(ws, code) {
      record({ kind: 'close', id: ws.data.id, code });
    },
  },
});

record({ kind: 'listening', port: server.port });
console.log(`listening 127.0.0.1:${server.port}`);
