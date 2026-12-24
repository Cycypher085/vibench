import { expect, setSystemTime, test } from 'bun:test';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { RpcError } from '../src/agents/codex/transport.ts';
import { FakeCodex } from './support/fake-codex.ts';
import type { DriverEvent } from '../src/agents/interface.ts';
import { driverContract } from './agent-contract.test.ts';
const options = {permissions: 'full' as const,cwd:'/tmp',planMode:true,model:'gpt-6.1-sol',effort:'low'};
const make = () => { const rpc = new FakeCodex(); const events: DriverEvent[]=[]; return {rpc,events,driver:new CodexDriver(()=>'/codex',rpc.factory)}; };
driverContract('Codex fake transport',()=>make().driver);
test('compact receives an empty receipt, can be interrupted, and holds sends until its own turn ends', async () => {
  const {rpc, driver} = make();
  const session = await driver.create(options, () => {});
  rpc.handle = async (method, params) => method === 'thread/compact/start' ? {} : rpc.result(method, params);
  await session.compact();
  expect(rpc.calls.at(-1)).toEqual({method:'thread/compact/start',params:{threadId:'thread-1'}});
  const next = session.send('next');
  const interrupt = session.interrupt();
  rpc.notify('turn/started',{threadId:'thread-1',turn:{id:'compact-1'}});
  await interrupt;
  await next;
  expect(rpc.calls.filter(c=>c.method.startsWith('turn/')).map(c=>c.method)).toEqual(['turn/interrupt','turn/start']);
  await session.stop();
});
test('open buffers output; uses explicit mode/model/effort; input is unchanged; ignores child turn state',async()=>{
 const {rpc,events,driver}=make();
 rpc.handle=async(method,params)=>{if(method==='thread/start') rpc.notify('thread/started',{thread:{id:'thread-1'}});return rpc.result(method,params);};
 const session=await driver.create(options,e=>events.push(e));
 expect(events.map(e=>e.type)).toEqual(['spawned','started','message']);
 expect(events[1]).toMatchObject({model:'gpt-6.1-sol',effort:'low'});
 expect(rpc.calls.some(c=>c.method==='turn/start')).toBe(false);
 await session.send('  原样\n\t');
 rpc.notify('turn/completed',{threadId:'child',turn:{id:'turn-1',status:'completed'}});
 await session.send('steer');
 expect(rpc.calls.filter(c=>c.method==='turn/start')[0]?.params).toMatchObject({input:[{type:'text',text:'  原样\n\t'}],collaborationMode:{mode:'plan',settings:{model:options.model,reasoning_effort:'low'}}});
 expect(rpc.calls.at(-1)?.method).toBe('turn/steer');
 await session.stop();
});
test('failed resume/model mismatch cleans up and never creates replacement or emits started',async()=>{
 for(const mismatch of [true,false]) {
 const {rpc,events,driver}=make(); rpc.handle=async(method,params)=>{if(method==='thread/resume'){if(!mismatch)throw new RpcError(-32600,'missing thread');return {...rpc.result(method,params),model:'wrong'};}return rpc.result(method,params);};
 await expect(driver.resume({agent:'codex',agentSessionId:'old'},options,e=>events.push(e))).rejects.toThrow();
 expect(rpc.closes).toBe(1);expect(events.some(e=>e.type==='started')).toBe(false);expect(rpc.calls.some(c=>c.method==='thread/start')).toBe(false);
 }
});
test('concurrent sends start one turn, interrupt during in-flight start waits for id, next send waits for completion',async()=>{
 const {rpc,driver}=make(); let accept!:()=>void; let interruptAccept!:()=>void;
 rpc.handle=async(method,params)=>{if(method==='turn/start')await new Promise<void>(r=>accept=r);if(method==='turn/interrupt'){await new Promise<void>(r=>interruptAccept=r);return {};}return rpc.result(method,params);};
 const session=await driver.create(options,()=>{});
 const first=session.send('first');await Bun.sleep(1);const interrupted=session.interrupt();const next=session.send('next');
 accept();await first;await Bun.sleep(1);expect(rpc.calls.at(-1)?.method).toBe('turn/interrupt');
 interruptAccept();await interrupted;await Bun.sleep(1);expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(1);
 rpc.notify('turn/completed',{threadId:'thread-1',turn:{id:'turn-1',status:'interrupted'}});
 await Bun.sleep(1);accept();await next;await session.stop();
});
test('uncertain steer never starts again; wrong response turn is unknown',async()=>{
 for(const error of [new Error('disconnected'),new RpcError(-32603,'internal'),null]) {
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async(method,params)=>{if(method==='turn/steer'){if(error)throw error;return {turnId:'wrong'};}return rpc.result(method,params);};
 await expect(session.send('once')).rejects.toThrow();expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(1);await session.stop();
 }
});
test('native requests keep numeric/string IDs; withdrawn and invalid answers cannot consume a request',async()=>{
 const {rpc,events,driver}=make();const session=await driver.create(options,e=>events.push(e));await session.send('first');
 rpc.handlers.message({id:'native-1',method:'item/tool/requestUserInput',params:{threadId:'thread-1',turnId:'turn-1',questions:[{id:'q'}]}});
 const req=events.find(e=>e.type==='request')!;if(req.type!=='request')throw Error();
 await expect(session.answer(req.requestId,{answers:{}})).rejects.toThrow();
 await session.answer(req.requestId,{answers:{q:{answers:['  a,b\n']}}});expect(rpc.replies[0]).toEqual({id:'native-1',response:{answers:{q:{answers:['  a,b\n']}}}});
 rpc.handlers.message({id:2,method:'unknown/request',params:{threadId:'thread-1',turnId:'turn-1'}});
 const unknown=events.filter(e=>e.type==='request').at(-1)!;if(unknown.type!=='request')throw Error();
 expect(rpc.replies).toHaveLength(1);rpc.notify('serverRequest/resolved',{threadId:'thread-1',requestId:2});
 await expect(session.answer(unknown.requestId,{})).rejects.toMatchObject({code:'request_not_found'});await session.stop();expect(events.at(-1)?.type).toBe('exited');
});

test('only verified no-active-turn rejection falls back, and old A rejection cannot redirect into B',async()=>{
 for(const replaced of [false,true]) {
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('A');
 rpc.handle=async(method,params)=>{if(method==='turn/steer'){if(replaced)rpc.notify('turn/started',{threadId:'thread-1',turn:{id:'B'}});throw new RpcError(-32600,'no active turn to steer');}return rpc.result(method,params);};
 if(replaced)await expect(session.send('once')).rejects.toThrow();else await session.send('once');
 expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(replaced?1:2);await session.stop();
 }
});
test('completion before start acknowledgement must not leave a phantom active turn',async()=>{
 const {rpc,driver}=make();rpc.handle=async(method,params)=>{const result=rpc.result(method,params);if(method==='turn/start')rpc.notify('turn/completed',{threadId:'thread-1',turn:{id:result.turn.id,status:'completed'}});return result;};
 const session=await driver.create(options,()=>{});await Promise.all([session.send('first'),session.send('second')]);expect(rpc.calls.filter(c=>c.method==='turn/start')).toHaveLength(2);await session.stop();
});

test('opening rejects missing authentication, unavailable model and unsupported effort before thread creation',async()=>{
 for(const failure of ['authentication','model','effort'] as const) {
  const {rpc,driver,events}=make();
  rpc.handle=async(method,params)=>method==='getAuthStatus'&&failure==='authentication'?{authMethod:null,authToken:null,requiresOpenaiAuth:true}:rpc.result(method,params);
  await expect(driver.create({...options,...(failure==='model'?{model:'nonexistent'}:{}),...(failure==='effort'?{effort:'maximum'}:{})},e=>events.push(e))).rejects.toMatchObject({code:failure==='authentication'?'agent_not_authenticated':failure==='model'?'model_unavailable':'effort_unsupported'});
  expect(rpc.calls.some(c=>c.method==='thread/start')).toBe(false);expect(rpc.closes).toBe(1);expect(events.some(e=>e.type==='started')).toBe(false);
 }
});

test('verified idle interrupt race is a no-op, with no phantom barrier for the next message',async()=>{
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async(method,params)=>{if(method==='turn/interrupt')throw new RpcError(-32600,'no active turn to interrupt');return rpc.result(method,params);};
 await session.interrupt();await session.send('next');expect(rpc.calls.at(-1)?.method).toBe('turn/start');await session.stop();
});

test('Codex versions are diagnostic, including unknown old/new and development builds',async()=>{
 for(const version of ['0.160.0','0.162.1','0.999.0','development']) {
  const {rpc,driver}=make();rpc.handle=async(method,params)=>method==='initialize'?{userAgent:`vibench/${version}`} : rpc.result(method,params);
  expect((await driver.inspect(AbortSignal.timeout(1000))).version).toBe(version==='development'?'vibench/development':version);
  await new Promise(resolve=>setImmediate(resolve));expect(rpc.closes).toBe(1);
 }
});

test('cleanup failure after initialization failure exposes ownership to SessionManager',async()=>{
 const {rpc,driver,events}=make();rpc.handle=async()=>{throw new Error('initialize failed');};
 rpc.close=async()=>{throw new Error('cannot confirm process exit');};
 const error=await driver.create(options,e=>events.push(e)).catch(error=>error);
 expect(error.ownedSession).toBeDefined();expect(events.some(e=>e.type==='exited')).toBe(false);
});

test('stop retains ownership on failure but allows an explicit cleanup retry',async()=>{
 const {rpc,driver,events}=make();const session=await driver.create(options,e=>events.push(e));
 const close=rpc.close.bind(rpc);let first=true;
 rpc.close=async()=>{if(first){first=false;throw new Error('close deadline');}await close();};
 await expect(session.stop()).rejects.toThrow('close deadline');expect(events.some(e=>e.type==='exited')).toBe(false);
 await session.stop();expect(events.at(-1)?.type).toBe('exited');
});

test('answer waits for the response write and retains the request when writing fails',async()=>{
 const {rpc,driver,events}=make();const session=await driver.create(options,e=>events.push(e));
 rpc.handlers.message({id:1,method:'unknown/request',params:{}});
 const req=events.find(e=>e.type==='request')!;if(req.type!=='request')throw Error();
 const failure=Promise.reject(new Error('response write failed'));void failure.catch(()=>{});
 rpc.respond=()=>failure;
 await expect(session.answer(req.requestId,{$error:{code:-32601,message:'unsupported'}})).rejects.toMatchObject({code:'send_unknown'});
 rpc.respond=()=>{};await session.answer(req.requestId,{$error:{code:-32601,message:'unsupported'}});await session.stop();
});

// Characterization of the session's timing and cleanup, kept while the driver is restructured.
const requests=(events:DriverEvent[])=>events.filter((e):e is Extract<DriverEvent,{type:'request'}>=>e.type==='request');
test('a completed turn cancels its own requests before the completion is forwarded; exit cancels the rest before exited',async()=>{
 for(const [status,reason] of [['interrupted','interrupted'],['completed','withdrawn'],['failed','withdrawn']] as const) {
  const {rpc,events,driver}=make();const session=await driver.create(options,e=>events.push(e));await session.send('first');
  rpc.handlers.message({id:1,method:'item/tool/requestUserInput',params:{threadId:'thread-1',turnId:'turn-1',itemId:'call-1',questions:[{id:'q'}]}});
  rpc.handlers.message({id:2,method:'item/commandExecution/requestApproval',params:{threadId:'thread-1',turnId:'turn-2'}});
  const [own,other]=requests(events);
  expect(own).toMatchObject({name:'item/tool/requestUserInput',toolUseId:'call-1',input:{turnId:'turn-1'}});expect(other).not.toHaveProperty('toolUseId');
  const completion={method:'turn/completed',params:{threadId:'thread-1',turn:{id:'turn-1',status}}};
  const before=events.length;rpc.handlers.message(completion);
  expect(events.slice(before)).toEqual([{type:'request_cancelled',requestId:own!.requestId,reason},{type:'message',message:completion}]);
  await session.stop();
  expect(events.slice(-2)).toEqual([{type:'request_cancelled',requestId:other!.requestId,reason:'session_ended'},{type:'exited',exitCode:0,signal:null}]);
 }
});
test('input queued behind an interrupted turn is never sent once the session stops; a later interrupt is a no-op',async()=>{
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async(method,params)=>method==='turn/interrupt'?{}:rpc.result(method,params);
 await session.interrupt();
 const next=session.send('next').catch(error=>error);await Bun.sleep(1);
 await session.stop();
 expect(await next).toMatchObject({code:'session_not_found'});
 await session.interrupt();
 expect(rpc.calls.map(c=>c.method).filter(m=>m.startsWith('turn/'))).toEqual(['turn/start','turn/interrupt']);
});
test('an interrupted turn that never ends times out the next input without sending it',async()=>{
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async(method,params)=>method==='turn/interrupt'?{}:rpc.result(method,params);
 await session.interrupt();
 const next=session.send('next').catch(error=>error);await Bun.sleep(1);
 try { setSystemTime(new Date(Date.now()+26000));expect(await next).toMatchObject({code:'agent_timeout'}); }
 finally { setSystemTime(); }
 expect(rpc.calls.map(c=>c.method).filter(m=>m.startsWith('turn/'))).toEqual(['turn/start','turn/interrupt']);
 await session.stop();
});
test('a rejected interrupt keeps its native reason and does not hold the next input back',async()=>{
 const {rpc,driver}=make();const session=await driver.create(options,()=>{});await session.send('first');
 rpc.handle=async(method,params)=>{if(method==='turn/interrupt')throw new RpcError(-32603,'interrupt failed');return rpc.result(method,params);};
 await expect(session.interrupt()).rejects.toMatchObject({code:'internal_error',message:expect.stringContaining('interrupt failed')});
 await session.send('next');
 expect(rpc.calls.at(-1)).toMatchObject({method:'turn/steer',params:{expectedTurnId:'turn-1'}});
 await session.stop();
});
test('an exit while the thread opens is a disconnection, never a started session',async()=>{
 const {rpc,events,driver}=make();
 rpc.handle=async(method,params)=>{const result=rpc.result(method,params);if(method==='thread/start')rpc.handlers.exit({code:1,signal:null});return result;};
 await expect(driver.create(options,e=>events.push(e))).rejects.toMatchObject({code:'agent_disconnected'});
 expect(events.some(e=>e.type==='started')).toBe(false);expect(rpc.closes).toBe(1);
});
test('the opened thread must keep the requested effort, the openai provider and the resumed thread',async()=>{
 for(const [field,value,code] of [['reasoningEffort','high','effort_unsupported'],['modelProvider','other','capability_unavailable'],['thread',{id:'other'},'agent_protocol_error']] as const) {
  const {rpc,events,driver}=make();
  rpc.handle=async(method,params)=>method==='thread/resume'?{...rpc.result(method,params),[field]:value}:rpc.result(method,params);
  await expect(driver.resume({agent:'codex',agentSessionId:'old'},options,e=>events.push(e))).rejects.toMatchObject({code});
  expect(events.some(e=>e.type==='started')).toBe(false);expect(rpc.closes).toBe(1);
 }
});

for (const resume of [false, true]) for (const effort of [undefined, 'low']) {
 test(`herdr skills are disabled on ${resume ? 'resume' : 'start'}, effort=${effort}`, async () => {
  const {rpc,driver}=make();
  const configured={...options,effort};
  const session=resume
   ? await driver.resume({agent:'codex',agentSessionId:'original'},configured,()=>{})
   : await driver.create(configured,()=>{});
  try {
   const opened=rpc.calls.find(c=>c.method===(resume?'thread/resume':'thread/start'))!;
   expect(opened.params.config).toEqual({
    ...(effort ? {model_reasoning_effort:effort} : {}),
    'skills.config':[{name:'herdr',enabled:false},{name:'herdr-coordinator',enabled:false}],
   });
   expect(rpc.calls.some(c=>c.method==='skills/list')).toBe(false);
   if(resume) expect(opened.params.threadId).toBe('original');
  } finally { await session.stop(); }
 });
}
