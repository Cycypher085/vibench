// Explicit WebAuthn lab. The opt-in remote variant only uses fresh synthetic sockets.
import { createHash } from 'node:crypto';
import { syntheticMobile } from './support/mobile-fixture.ts';
import { it, expect } from '@vibench/test-kit';
import { readFileSync, writeFileSync, lstatSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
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
    const file = join(dir, 'reg');
    const meta = lstatSync(file);
    expect(meta.isFile() && meta.uid === process.getuid!() && !(meta.mode & 0o077)).toBe(true);
    const { relayUrl, hostId, credential } = JSON.parse(readFileSync(file, 'utf8'));
    let webOrigin = 'http://localhost:4623';
    const cloud = process.env.VIBENCH_SYNTHETIC_EDGE;
    const label = cloud ? process.env.VIBENCH_COMPANION_NAME : undefined;
    if (label !== undefined) expect(label).toMatch(/^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u);
    const clean: Array<() => unknown> = [];
    if (cloud) {
      expect(cloud).toMatch(/^[a-f0-9]{10}$/);
      webOrigin = 'https://vb-mobile-' + cloud + '.pages.dev';
      expect(process.env.VIBENCH_WEB_ORIGIN).toBe(webOrigin);
      expect(relayUrl).toBe(process.env.VIBENCH_RELAY_URL);
      expect(relayUrl).toMatch(/^wss:\/\/vb-relay-[0-9a-f]{10}\.[a-z0-9-]+\.workers\.dev\/ws$/);
      expect(new URL(relayUrl).hostname.split('.')[0]).toBe('vb-relay-' + cloud);
    } else expect(relayUrl).toBe('ws://127.0.0.1:15987/ws');
    try {
      if (cloud) {
        const temp = mkdtempSync(join(dir, 'demo-'));
        const previous = process.env.VIBENCH_MOBILE_DIR!;
        process.env.VIBENCH_MOBILE_DIR = temp;
        clean.push(() => {
          process.env.VIBENCH_MOBILE_DIR = previous;
          rmSync(temp, { recursive: true, force: true });
        });
        for (const t of ['assistant', 'codex'] as const) clean.push(await syntheticMobile(temp, t, label));
      }
      const server = await hostedServer({
        relayStateDir: joinedHost({ relayUrl, hostId, credential }),
        webOrigin,
        ...(label && { hostName: 'Mac', passkeyDisplayName: label }),
      });
      await server.connectDispatcher();
      if (cloud) {
        const marker = join(dir, 'synthetic-ready');
        writeFileSync(marker, webOrigin, { mode: 0o600, flag: 'wx' });
        clean.push(() => rmSync(marker, { force: true }));
      }
      const project = await createProject(server, join(dir, 'example'));
      await createIssue(server, project.id, { title: '移动版 · 首次配对', description: '检查断线后的恢复' });
      const localGrant=!cloud&&process.env.VIBENCH_LAB_GRANT==='1';
      if(localGrant)clean.push(await syntheticMobile(process.env.VIBENCH_MOBILE_DIR!,'codex'));
      let n = 0;
      while (existsSync(join(dir, 'pair-' + (n + 1)))) n++;
      let first = true;
      while (!existsSync(join(dir, 'end')) && n < 12) {
        if (first || existsSync(join(dir, 'new' + n))) {
          first = false;
          const result = await server.api.post('/api/passkey-links');
          expect(result.status).toBe(200);
          writeFileSync(join(dir, 'pair-' + ++n), result.body.url, { mode: 0o600, flag: 'wx' });
          console.log('ready', n);
        }
        if(localGrant&&!existsSync(join(dir,'fixture-device'))){
          const paired=server.runtime.db.$client.prepare('SELECT passkeyId FROM logins WHERE passkeyId IS NOT NULL').get()?.passkeyId;
          if(paired){
            const device=createHash('sha256').update('mobile-v1\0'+String(paired)).digest('hex');
            writeFileSync(join(process.env.VIBENCH_MOBILE_DIR!,'projects.json'),JSON.stringify([
              {device,project:project.id,alias:'Example',until:Date.now()+300000}
            ]),{mode:0o600,flag:'wx'});
            writeFileSync(join(dir,'fixture-device'),device,{mode:0o600,flag:'wx'});
          }
        }
        await delay(500);
      }
    } finally {
      for (const close of clean.reverse()) await close();
    }
  }, 3600000);
} else {
  it('does not open a mobile lab without both private directories', () =>
    expect(Boolean(dir && process.env.VIBENCH_MOBILE_DIR)).toBe(false));
}
