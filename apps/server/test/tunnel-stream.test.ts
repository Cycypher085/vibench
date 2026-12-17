import {afterEach,describe,it,expect,vi} from '@vibench/test-kit';
import {createEventStream,StreamRegistry} from '../src/relay/streams.ts';
it('ready precedes synchronous subscription events; cancel unregisters',async()=>{
 let disposed=0;const abort=new AbortController();const registry=new StreamRegistry();
 const stream=createEventStream({ready:{type:'ready'},signal:abort.signal,pingMs:60000,subscribe:send=>{send({type:'event'});return()=>{disposed++;};},registry,identity:{loginHash:'l',passkeyId:'p',expiresAt:new Date(Date.now()+10000).toISOString()}});
 const reader=stream.getReader();expect(new TextDecoder().decode((await reader.read()).value)).toContain('ready');expect(new TextDecoder().decode((await reader.read()).value)).toContain('event');
 expect(registry.size).toBe(1);await reader.cancel();expect(disposed).toBe(1);expect(registry.size).toBe(0);
});
it('slow subscriber closes at byte budget; abort before ready never subscribes',async()=>{
 let send!:(value:unknown)=>void,disposed=0;const registry=new StreamRegistry();const abort=new AbortController();
 const stream=createEventStream({ready:{type:'ready'},signal:abort.signal,pingMs:60000,subscribe:fn=>{send=fn;return()=>{disposed++;};},registry,identity:{loginHash:'l',passkeyId:'p',expiresAt:new Date(Date.now()+10000).toISOString()}});
 send({payload:'x'.repeat(1024*1024)});expect(disposed).toBe(1);expect(registry.size).toBe(0);await expect(stream.getReader().read()).rejects.toThrow('stream_limit');
 abort.abort();let subscriptions=0;const cancelled=createEventStream({ready:{},signal:abort.signal,pingMs:60000,subscribe:()=>{subscriptions++;return()=>{};},registry,identity:{loginHash:'l',passkeyId:null,expiresAt:new Date().toISOString()}});expect(subscriptions).toBe(0);expect((await cancelled.getReader().read()).done).toBe(true);
});
it('registry closes by login or passkey and unregister is idempotent',()=>{
 const registry=new StreamRegistry();let closed=0;
 const remove=registry.register({loginHash:'a',passkeyId:'p',expiresAt:''},()=>closed++);registry.register({loginHash:'b',passkeyId:'q',expiresAt:''},()=>closed++);
 registry.closeByLogin('a');remove();expect(closed).toBe(1);registry.closeByPasskey('q');expect(closed).toBe(2);expect(registry.size).toBe(0);
});
it('revocation discards queued ready and business events',async()=>{
 const registry=new StreamRegistry();const stream=createEventStream({ready:{type:'ready'},signal:new AbortController().signal,pingMs:60000,subscribe:send=>{send({secret:'queued'});return()=>{};},registry,identity:{loginHash:'l',passkeyId:'p',expiresAt:''}});
 registry.closeByLogin('l');await expect(stream.getReader().read()).rejects.toThrow('stream_closed');expect(registry.size).toBe(0);
});
it('tunnel SSE reserves its queue in the shared budget and releases on cancel',async()=>{
 const {TunnelBudget}=await import('../src/relay/budget.ts');const budget=new TunnelBudget(),registry=new StreamRegistry();
 const stream=createEventStream({ready:{type:'ready'},signal:new AbortController().signal,pingMs:60000,subscribe:()=>()=>{},registry,identity:{loginHash:'l',passkeyId:'p',expiresAt:''},budget});expect(budget.bytes).toBe(1024*1024);await stream.cancel();expect(budget.bytes).toBe(0);
});
describe('registry expiry and revocation races', () => {
 afterEach(() => { vi.useRealTimers(); });
 it('a timer closes an entry at its expiry with no request; renew moves it; sweep closes everything due', () => {
  vi.useFakeTimers();
  const registry = new StreamRegistry({ now: () => new Date() });
  let closed = 0;
  registry.register({ loginHash: 'l', passkeyId: null, expiresAt: new Date(Date.now() + 1000).toISOString() }, () => closed++);
  vi.advanceTimersByTime(999); expect(closed).toBe(0);
  vi.advanceTimersByTime(1); expect(closed).toBe(1); expect(registry.size).toBe(0);
  registry.register({ loginHash: 'm', passkeyId: null, expiresAt: new Date(Date.now() + 1000).toISOString() }, () => closed++);
  registry.renew('m', new Date(Date.now() + 5000).toISOString());
  vi.advanceTimersByTime(4999); expect(closed).toBe(1);
  vi.advanceTimersByTime(1); expect(closed).toBe(2);
  registry.close();
 });
 it('expiries beyond what one timer can wait are reached in steps', () => {
  vi.useFakeTimers();
  const registry = new StreamRegistry({ now: () => new Date() });
  let closed = 0;
  const days = 180 * 24 * 3600_000;
  registry.register({ loginHash: 'l', passkeyId: null, expiresAt: new Date(Date.now() + days).toISOString() }, () => closed++);
  vi.advanceTimersByTime(days - 1); expect(closed).toBe(0);
  vi.advanceTimersByTime(1); expect(closed).toBe(1);
 });
 it('an entry whose login was revoked while it was being registered closes at once', () => {
  const active = new Set(['live']);
  const registry = new StreamRegistry({ isActive: hash => active.has(hash) });
  let closed = 0;
  registry.register({ loginHash: 'gone', passkeyId: 'p', expiresAt: new Date(Date.now() + 10000).toISOString() }, () => closed++);
  expect(closed).toBe(1); expect(registry.size).toBe(0);
  const unregister = registry.register({ loginHash: 'live', passkeyId: 'p', expiresAt: new Date(Date.now() + 10000).toISOString() }, () => closed++);
  expect(closed).toBe(1); expect(registry.size).toBe(1);
  unregister(); registry.close();
 });
 it('closing by several logins at once', () => {
  const registry = new StreamRegistry();
  let closed = 0;
  for (const hash of ['a', 'b', 'c']) registry.register({ loginHash: hash, passkeyId: null, expiresAt: new Date(Date.now() + 10000).toISOString() }, () => closed++);
  registry.closeByLogins(['a', 'c']);
  expect(closed).toBe(2); expect(registry.size).toBe(1);
  registry.close();
 });
 it('a login removed behind the revocation hook (security review #13) closes within one recheck; one read per login, none while idle', () => {
  vi.useFakeTimers();
  const active = new Set(['a', 'b']);
  let reads = 0;
  const registry = new StreamRegistry({ isActive: hash => { reads++; return active.has(hash); }, recheckMs: 1000 });
  vi.advanceTimersByTime(5000); expect(reads).toBe(0);
  let closed = 0;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  registry.register({ loginHash: 'a', passkeyId: 'p', expiresAt }, () => closed++);
  registry.register({ loginHash: 'a', passkeyId: 'p', expiresAt }, () => closed++);
  registry.register({ loginHash: 'b', passkeyId: null, expiresAt }, () => closed++);
  reads = 0;
  active.delete('a');
  vi.advanceTimersByTime(999); expect(closed).toBe(0);
  vi.advanceTimersByTime(1); expect(closed).toBe(2); expect(registry.size).toBe(1); expect(reads).toBe(2);
  active.delete('b');
  vi.advanceTimersByTime(1000); expect(closed).toBe(3); expect(registry.size).toBe(0);
  reads = 0;
  vi.advanceTimersByTime(5000); expect(reads).toBe(0);
  registry.close();
 });
});
