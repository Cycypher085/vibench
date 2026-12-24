import { expect, test } from 'bun:test';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { RpcError } from '../src/agents/codex/transport.ts';
import { FakeCodex } from './support/fake-codex.ts';
import type { DriverEvent } from '../src/agents/interface.ts';

const options={permissions: 'full' as const,cwd:'/tmp',planMode:false,model:'gpt-6.1-sol',effort:'low'};
function setup(method:string,result:unknown) {
 const rpc=new FakeCodex();
 rpc.handle=async(name,params)=>name===method?result:rpc.result(name,params);
 return {rpc,driver:new CodexDriver(()=>'/codex',rpc.factory)};
}
test('inspection rejects malformed consumed fields without exposing payload or creating a thread',async()=>{
 for(const [method,result] of [
  ['initialize',null],['initialize',{userAgent:17}],
  ['account/read',{}],['account/read',{account:'private-value',requiresOpenaiAuth:false}],
  ['model/list',{data:[{model:'private-value'}],nextCursor:null}],
  ['model/list',{data:[],nextCursor:123}],
 ] as const) {
  const {rpc,driver}=setup(method,result);
  const error=await driver.inspect(AbortSignal.timeout(1000)).catch(e=>e);
  expect(error.code).toBe('agent_protocol_error');expect(error.message).toContain(method);
  expect(error.message).not.toContain('private-value');
  expect(rpc.calls.some(c=>c.method.startsWith('thread/'))).toBe(false);expect(rpc.closes).toBe(1);
 }
});
test('repeated pagination cursor fails promptly rather than hanging inspection',async()=>{
 const {rpc,driver}=setup('model/list',{data:[],nextCursor:'repeat'});
 let pages=0;rpc.handle=async(method,params)=>{if(method==='model/list'){if(++pages>3)throw Error('test page bound exceeded');return {data:[],nextCursor:'repeat'};}return rpc.result(method,params);};
 await expect(driver.inspect(AbortSignal.timeout(1000))).rejects.toMatchObject({code:'agent_protocol_error'});
 expect(pages).toBe(2);expect(rpc.closes).toBe(1);
});
test('ever-changing cursors have a finite bound even while opening without an inspection signal',async()=>{
 const rpc=new FakeCodex();let pages=0;
 rpc.handle=async(method,params)=>{
  if(method==='model/list'){if(++pages>101)throw Error('unbounded pagination');return {data:[],nextCursor:`page-${pages}`};}
  return rpc.result(method,params);
 };
 await expect(new CodexDriver(()=>'/codex',rpc.factory).create(options,()=>{})).rejects.toMatchObject({code:'agent_protocol_error'});
 expect(pages).toBeLessThanOrEqual(100);expect(rpc.closes).toBe(1);
});
test('additional fields are accepted; absent unused optional endpoints do not disable normal mode',async()=>{
 const rpc=new FakeCodex();rpc.handle=async(method,params)=>{
  if(method==='collaborationMode/list'||method==='experimentalFeature/list')throw new RpcError(-32600,'unknown variant');
  return {...rpc.result(method,params),future:{anything:true}};
 };
 const driver=new CodexDriver(()=>'/codex',rpc.factory);
 expect((await driver.inspect(AbortSignal.timeout(1000))).authenticated).toBe(true);
 // The inspection ends its process behind its answer; here the session has the same one.
 await new Promise(resolve=>setImmediate(resolve));
 const session=await driver.create(options,()=>{});await session.send('normal');await session.stop();
 expect(rpc.calls.some(c=>c.method==='collaborationMode/list'||c.method==='experimentalFeature/list')).toBe(false);
});
test('missing diagnostic version alone does not reject a compatible server',async()=>{
 const {driver}=setup('initialize',{});
 expect((await driver.inspect(AbortSignal.timeout(1000))).authenticated).toBe(true);
});
test('selected plan mode must be discoverable before any thread or input is created',async()=>{
 for(const result of [{data:[]},{data:[{mode:'default'}]},null]) {
  const {rpc,driver}=setup('collaborationMode/list',result);
  await expect(driver.create({...options,planMode:true},()=>{})).rejects.toMatchObject({code:result===null?'agent_protocol_error':'capability_unavailable'});
  expect(rpc.calls.some(c=>c.method.startsWith('thread/')||c.method.startsWith('turn/'))).toBe(false);expect(rpc.closes).toBe(1);
 }
});
test('malformed start and resume cannot emit started or fall back to replacement thread',async()=>{
 for(const method of ['thread/start','thread/resume'])for(const field of ['thread','model','cwd','reasoningEffort']) {
  const rpc=new FakeCodex();const events:DriverEvent[]=[];
  rpc.handle=async(name,params)=>{const result=rpc.result(name,params);if(name===method)delete result[field];return result;};
  const driver=new CodexDriver(()=>'/codex',rpc.factory);
  const run=method==='thread/start'?driver.create(options,e=>events.push(e)):driver.resume({agent:'codex',agentSessionId:'original'},options,e=>events.push(e));
  await expect(run).rejects.toMatchObject({code:'agent_protocol_error'});
  expect(events.some(e=>e.type==='started')).toBe(false);expect(rpc.closes).toBe(1);
  expect(rpc.calls.filter(c=>c.method.startsWith('thread/'))).toHaveLength(1);
 }
});
test('critical malformed lifecycle is rejected before forwarding; unrelated notifications preserve their exact payload',async()=>{
 const {rpc,driver}=setup('unused',{});const events:DriverEvent[]=[];
 const session=await driver.create(options,e=>events.push(e));
 const unknown={method:'future/telemetry',params:{future:'original'}};rpc.handlers.message(unknown);
 expect(events.at(-1)).toEqual({type:'message',message:unknown});
 for(const message of [
  {method:'turn/completed',params:{threadId:'thread-1',turn:{status:'completed'}}},
  {method:'turn/completed',params:{threadId:'thread-1',turn:{id:'turn-1',status:'future'}}},
  {method:'turn/started',params:{turn:{id:'turn-1'}}},
  {method:'item/completed',params:{threadId:'thread-1',turnId:'turn-1',item:{id:'item-1',type:'agentMessage'}}},
  {method:'item/completed',params:{threadId:'thread-1',turnId:'turn-1',item:{id:'item-1',type:'commandExecution',status:'future'}}},
  {method:'item/completed',params:{threadId:'thread-1',turnId:'turn-1',item:{id:'item-1',type:'fileChange'}}},
  {id:1,method:'item/tool/requestUserInput',params:{threadId:'thread-1',turnId:'turn-1',questions:'private-value'}},
 ]) {
  const count=events.length;expect(()=>rpc.handlers.message(message)).toThrow();expect(events).toHaveLength(count+1);
  expect(events.at(-1)).toMatchObject({type:'message',message:{method:'vibench/protocolError',params:{original:message}}});
 }
 await session.stop();
});
test('native operation errors retain their original diagnostic reason and numeric code',async()=>{
 for(const [code,reason] of [[-32603,'workspace routing discovery timed out'],[-32001,'authentication token expired']] as const) {
  const {rpc,driver}=setup('unused',{});
  rpc.handle=async(method,params)=>{if(method==='model/list')throw new RpcError(code,reason);return rpc.result(method,params);};
  const error=await driver.inspect(AbortSignal.timeout(1000)).catch(e=>e);
  expect(error.code).toBe('internal_error');expect(error.message).toContain(reason);expect(error.message).toContain(String(code));
  expect(error.message).toContain('model/list');expect(rpc.closes).toBe(1);
 }
});
test('RPC rejection carries operation diagnostics, while invalid send receipts remain unknown with no resend',async()=>{
 for(const rejection of [new RpcError(-32601,'Method not found'),new RpcError(-32600,'Invalid request: unknown variant'),new RpcError(-32602,'Invalid params')]) {
  const {rpc,driver}=setup('unused',{});rpc.handle=async(method,params)=>{if(method==='collaborationMode/list')throw rejection;return rpc.result(method,params);};
  await expect(driver.create({...options,planMode:true},()=>{})).rejects.toMatchObject({code:'agent_protocol_error',message:expect.stringContaining('collaborationMode/list')});
 }
 for(const result of [null,{}, {turn:{id:42}}, {turn:{id:'turn-1',status:'future'}}]) {
  const {rpc,driver}=setup('turn/start',result);const session=await driver.create(options,()=>{});
  await expect(session.send('once')).rejects.toMatchObject({code:'send_unknown'});
  expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(1);await session.stop();
 }
 const {rpc,driver}=setup('unused',{});const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async()=>null;
 await expect(session.send('second')).rejects.toMatchObject({code:'send_unknown'});
 expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(1);await session.stop();
});
