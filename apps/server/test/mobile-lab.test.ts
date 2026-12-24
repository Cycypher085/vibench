// Explicit two-process WebAuthn lab only. No public listener, production user, real project or default pairing.
import { it, expect } from '@vibench/test-kit';
import { readFileSync, writeFileSync, lstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { joinedHost } from './support/host.ts';
import { hostedServer } from './support/passkeys.ts';
import { createIssue, createProject } from './support/harness.ts';
const dir = process.env.VIBENCH_EDGE_LAB;
if (dir && process.env.VIBENCH_MOBILE_DIR) {
  it('loopback mobile lab, temporary WebAuthn links', async () => {
    const st = lstatSync(dir);
    expect(st.isDirectory() && st.uid === process.getuid!() && !(st.mode & 0o077)).toBe(true);
    const { relayUrl, hostId, credential } = JSON.parse(readFileSync(join(dir, 'reg'), 'utf8'));
    expect(relayUrl).toBe('ws://127.0.0.1:15987/ws');
    const server = await hostedServer({
      relayStateDir: joinedHost({ relayUrl, hostId, credential }),
      webOrigin: 'http://localhost:4623',
    });
    await server.connectDispatcher();
    const project = await createProject(server, join(dir, 'example'));
    await createIssue(server, project.id, { title: '移动版 · 首次配对', description: '检查断线后的恢复' });
    let n = 0;
    while (!existsSync(join(dir, 'end')) && n < 12) {
      if (!n || existsSync(join(dir, 'new' + n))) {
        const result = await server.api.post('/api/passkey-links');
        expect(result.status).toBe(200);
        writeFileSync(join(dir, 'pair-' + ++n), result.body.url, { mode: 0o600, flag: 'wx' });
        console.log('ready', n);
      }
      await delay(500);
    }
  }, 3600000);
} else {
  it('does not open a mobile lab without both private directories', () =>
    expect(Boolean(dir && process.env.VIBENCH_MOBILE_DIR)).toBe(false));
}
