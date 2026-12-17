import { describe, expect, it } from '@vibench/test-kit';
import { createProject, startTestServer } from './support/harness.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';

const machine = { name: 'Same Mac', version: '0.1', os: 'darwin', arch: 'arm64' };
async function paired(s: Awaited<ReturnType<typeof startTestServer>>) {
  const created = await s.api.post('/api/devices/pairings', { name: 'Same Mac' });
  expect(created.status).toBe(201);
  const result = await s.anonymous().post('/dispatcher/pair', { code: created.body.code, ...machine });
  expect(result.status).toBe(200);
  return { ...result.body, code: created.body.code };
}
describe('device identity', () => {
  it('keeps same-name devices separate and records hello facts', async () => {
    const s = await startTestServer({ publicUrl: 'https://example.test' });
    const a = await paired(s), b = await paired(s);
    for (const p of [a,b]) await s.connectDispatcher({secret:p.token,hello:{dispatcher:{...machine,id:p.deviceId,home:'/Users/test',sshPublicKey:'ssh-ed25519 test',claudeProxy:'none',autoUpdate:true}}});
    const list = (await s.api.get('/api/devices')).body.devices;
    expect(list).toHaveLength(2);
    expect(list.every((d: any) => d.online && d.claudeProxy === 'none')).toBe(true);
  });
  it('binds credentials to id and rejects removed identities, including shared-secret reconnect', async () => {
    const s = await startTestServer({ publicUrl: 'https://example.test' });
    const p = await paired(s);
    const wrong = await FakeDispatcher.open({url:s.wsUrl,secret:p.token});
    wrong.sendHello({dispatcher:{...machine,id:'dsp_someoneelse'}});
    expect((await wrong.waitForClose()).code).toBe(4401);
    const d = await s.connectDispatcher({secret:p.token,hello:{dispatcher:{...machine,id:p.deviceId}}});
    const removed = await fetch(`${s.url}/api/devices/${p.deviceId}`,{method:'DELETE',headers:s.api.headers()});
    expect(removed.status).toBe(204);
    expect((await d.waitForClose()).code).toBe(4401);
    const again = await FakeDispatcher.open({url:s.wsUrl,secret:p.token});
    expect((await again.waitForClose()).code).toBe(4401);
    const shared = await FakeDispatcher.open({url:s.wsUrl,secret:s.runtime.config.dispatcherSecret!});
    shared.sendHello({dispatcher:{...machine,id:p.deviceId}});
    expect((await shared.waitForClose()).code).toBe(4401);
    expect((await s.api.get('/api/devices')).body.devices).toEqual([]);
  });
  it('preserves shared-secret devices and refuses master removal', async () => {
    const s = await startTestServer(); await s.connectDispatcher(); await createProject(s);
    const d = (await s.api.get('/api/devices')).body.devices[0];
    expect(d.online).toBe(true); expect(d.masterOf).toHaveLength(1);
    const r = await fetch(`${s.url}/api/devices/${d.id}`,{method:'DELETE',headers:s.api.headers()});
    expect(r.status).toBe(409); expect((await r.json() as {error:{code:string}}).error.code).toBe('device_is_master');
  });
  it('expires codes, refuses reuse and locks repeated failures', async () => {
    const s = await startTestServer({publicUrl:'https://example.test',loginMaxFailures:2});
    const p = await paired(s);
    expect((await s.anonymous().post('/dispatcher/pair',{...machine,code:p.code})).status).toBe(400);
    const fresh = (await s.api.post('/api/devices/pairings',{})).body;
    s.clock.advance(15*60_000);
    expect((await s.anonymous().post('/dispatcher/pair',{...machine,code:fresh.code})).status).toBe(400);
    expect((await s.anonymous().post('/dispatcher/pair',{...machine,code:'BAD'})).status).toBe(429);
    s.clock.advance(s.runtime.config.loginLockMs);
    await paired(s);
  });
  it('requires public URL and validates SSH targets', async () => {
    const s = await startTestServer(); await s.connectDispatcher();
    expect((await s.api.post('/api/devices/pairings',{})).status).toBe(503);
    const id=(await s.api.get('/api/devices')).body.devices[0].id;
    expect((await s.api.patch(`/api/devices/${id}`,{sshTarget:'me@mini.local:2222'})).body.device.sshTarget).toBe('me@mini.local:2222');
    expect((await s.api.patch(`/api/devices/${id}`,{sshTarget:'me@host; rm'})).status).toBe(400);
  });
});

it('pairing failure counters are isolated by source IP and store only hashes', async () => {
  const { PairingService } = await import('../src/domain/pairing.ts');
  const s=await startTestServer({publicUrl:'https://example.test',loginMaxFailures:1});
  const service=new PairingService(s.runtime.db,s.runtime.config,s.clock.now);
  const {code}=service.createCode();
  expect(()=>service.redeem({...machine,code:'WRONG'},'192.0.2.1')).toThrow();
  expect(()=>service.redeem({...machine,code},'192.0.2.1')).toThrow(/次数过多/);
  const redeemed=service.redeem({...machine,code},'192.0.2.2');
  const stored=s.runtime.db.$client.prepare('SELECT codeHash FROM pairing_codes').get();
  expect(stored?.codeHash).not.toBe(code);
  expect(s.runtime.db.$client.prepare('SELECT tokenHash FROM devices WHERE id=?').get(redeemed.deviceId)?.tokenHash).not.toBe(redeemed.token);
  expect(service.authenticate(redeemed.token)).toBe(redeemed.deviceId);
});
