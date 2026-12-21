import { createServer, request, type Server } from 'node:http';
import { chmodSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { createConnection } from 'node:net';
import { z } from 'zod';
import type { Store } from './store.ts';
import type { Relay } from './relay.ts';
import { memberId } from './members.ts';

const id = z.string().min(1).max(100);
const adminSchema = z.discriminatedUnion('command', [
  z.strictObject({ command: z.literal('member.show'), id: memberId }),
  z.strictObject({
    command: z.enum(['member.suspend', 'member.replace', 'member.resume']),
    id: memberId,
    revision: z.int().nonnegative(),
  }),
  z.strictObject({ command: z.literal('invite.create'), note: z.string().max(200).default('') }),
  z.strictObject({ command: z.literal('invite.list') }),
  z.strictObject({ command: z.literal('invite.revoke'), id }),
  z.strictObject({ command: z.literal('host.list') }),
  z.strictObject({ command: z.literal('host.revoke'), id }),
  z.strictObject({ command: z.literal('capacity.show') }),
  z.strictObject({ command: z.literal('capacity.raise'), from: z.int().positive(), to: z.int().positive() }),
  z.strictObject({ command: z.literal('health') }),
  z.strictObject({ command: z.literal('stats') }),
]);
export function dispatchAdmin(store: Store, relay: Relay | undefined, input: unknown): unknown {
  const message = adminSchema.parse(input);
  switch (message.command) {
    case 'member.show':
      return store.showMember(message.id);
    case 'member.replace':
    case 'member.suspend':
    case 'member.resume': {
      const action =
        message.command === 'member.replace' ? 'replace' : message.command === 'member.suspend' ? 'suspend' : 'resume';
      const hostId = store.changeMember(message.id, action, message.revision);
      // No await between committing revocation, detaching all peers and allowing another grant.
      if (hostId) relay?.disconnectRevoked(hostId);
      return store.showMember(message.id);
    }
    case 'invite.create': return store.createInvite(message.note);
    case 'invite.list': return store.listInvites();
    case 'invite.revoke': return store.revokeInvite(message.id);
    case 'host.list': return relay ? relay.listHosts() : store.listHosts().map(h => ({ ...h, connected: false, devices: { anonymous: 0, authenticated: 0, pending: 0 } }));
    case 'host.revoke': return relay ? relay.revokeHost(message.id) : store.revokeHost(message.id);
    case 'capacity.show': {
      const capacity = store.capacity();
      return capacity
        ? { enforced: true, ...capacity, free: Math.max(0, capacity.limit - capacity.used) }
        : { enforced: false };
    }
    case 'capacity.raise':
      return store.raiseLimit(message.from, message.to);
    case 'health': return { ok: true, online: !!relay };
    case 'stats': return relay ? relay.stats() : { online: false };
  }
}
export function safeAdminError(error: unknown) {
  return error instanceof Error &&
    [
      'invite_used_revoke_host',
      'member_revision_conflict',
      'member_suspended',
      'member_not_suspended',
      'capacity_conflict',
      'capacity_invalid',
      'capacity_not_enforced',
    ].includes(
      error.message,
    )
    ? error.message
    : 'admin_failed';
}
async function removeStaleSocket(path: string) {
  if (!existsSync(path)) return;
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection(path); socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); reject(new Error('admin_in_use')); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error('admin_in_use')); });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') { unlinkSync(path); resolve(); }
      else if (error.code === 'ENOENT') resolve(); else reject(error);
    });
  });
}
export async function startAdmin(socketPath: string, store: Store, relay: Relay): Promise<Server> {
  mkdirSync(dirname(socketPath), { recursive: true, mode: 0o700 }); chmodSync(dirname(socketPath), 0o700);
  await removeStaleSocket(socketPath);
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/') { res.writeHead(404).end(); return; }
      let bytes = 0; const chunks: Buffer[] = [];
      for await (const chunk of req) { bytes += chunk.length; if (bytes > 8192) { res.writeHead(413).end(); req.destroy(); return; } chunks.push(chunk); }
      const result = dispatchAdmin(store, relay, JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ result }));
    } catch (error) { res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: safeAdminError(error) })); }
  });
  server.maxConnections = 32; server.timeout = 5000;
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); chmodSync(socketPath, 0o600); resolve(); }); });
  return server;
}
export function adminRequest(socketPath: string, input: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(input);
    // agent: false — a pooled keep-alive socket to a relay that restarted on the same path fails with EPIPE.
    const req = request({ socketPath, agent: false, path: '/', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      let length = 0; const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => { length += chunk.length; if (length > 16 * 1024 * 1024) req.destroy(new Error('admin_response_too_large')); else chunks.push(chunk); });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const response = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (res.statusCode !== 200) reject(new Error(safeAdminError(new Error(response.error))));
          else resolve(response.result);
        } catch { reject(new Error('admin_failed')); }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('admin_timeout'))); req.on('error', reject); req.end(body);
  });
}
