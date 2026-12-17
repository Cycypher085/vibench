import type { Socket } from 'bun';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sample from '../fixtures/herdr/session-snapshot.json';
import started from '../fixtures/herdr/subscription-started.json';
import paneNotFound from '../fixtures/herdr/pane-not-found.json';

interface Client { buffer: string; subscriptions?: { type: string; pane_id?: string }[] }
export class FakeHerdr {
  readonly dir = mkdtempSync(join(tmpdir(), 'vb-herdr-'));
  readonly socketPath = join(this.dir, 'herdr.sock');
  readonly calls: { method: string; params: any }[] = [];
  readonly clients = new Set<Socket<Client>>();
  snapshot: any = structuredClone(sample);
  ping: any = { type: 'pong', version: '0.9.5', protocol: 22 };
  snapshotError?: { code: string; message: string };
  rejectPaneSubscriptions = 0;
  beforePaneSubscribe?: () => void;
  responseChunks?: string[];
  silent = false;
  private listener?: ReturnType<typeof Bun.listen<Client>>;

  constructor() { this.start(); }
  start() {
    this.listener = Bun.listen<Client>({
      unix: this.socketPath,
      socket: {
        open: (socket) => { socket.data = { buffer: '' }; this.clients.add(socket); },
        data: (socket, data) => {
          socket.data.buffer += data.toString();
          const end = socket.data.buffer.indexOf('\n');
          if (end < 0) return;
          const message = JSON.parse(socket.data.buffer.slice(0, end));
          this.calls.push(message);
          if (this.silent) return;
          if (this.responseChunks) {
            for (const chunk of this.responseChunks) socket.write(chunk);
            return;
          }
          const answer = (result: unknown) => socket.write(JSON.stringify({ id: message.id, result }) + '\n');
          const error = (value: unknown) => socket.write(JSON.stringify({ id: message.id, error: value }) + '\n');
          if (message.method === 'ping') answer(this.ping);
          if (message.method === 'session.snapshot') {
            if (this.snapshotError) error(this.snapshotError);
            else answer(this.snapshot);
          }
          if (message.method === 'events.subscribe') {
            const subscriptions = message.params.subscriptions;
            if (subscriptions.some((s: any) => s.pane_id)) {
              this.beforePaneSubscribe?.();
              if (this.rejectPaneSubscriptions-- > 0) {
                error(paneNotFound.error);
                socket.end();
                return;
              }
            }
            socket.data.subscriptions = subscriptions;
            answer(started.result);
          }
        },
        close: (socket) => { this.clients.delete(socket); },
        error: () => {},
      },
    });
  }
  get subscriptions() { return [...this.clients].filter((s) => s.data.subscriptions); }
  emit(event: unknown) {
    for (const socket of this.subscriptions) socket.write(JSON.stringify(event) + '\n');
  }
  loseEvents() { this.emit({ error: { code: 'events_lost', message: 'lagged' } }); }
  disconnect() {
    this.listener?.stop(true);
    this.listener = undefined;
    for (const client of this.clients) client.terminate();
    this.clients.clear();
  }
  stop() { this.disconnect(); rmSync(this.dir, { recursive: true, force: true }); }
}
