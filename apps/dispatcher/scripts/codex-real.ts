// Run from apps/dispatcher: mise exec -- bun scripts/codex-real.ts
// Opt-in experiment: uses the existing login through a symlink, never reads/copies credentials.
import {CodexDriver} from '../src/agents/codex/driver.ts';
import {StdioTransport} from '../src/agents/codex/transport.ts';
import {appendFileSync} from 'node:fs';
import type {DriverEvent,AgentSession} from '../src/agents/interface.ts';
import {mkdir,symlink,writeFile,unlink} from 'node:fs/promises';
import type {JsonObject} from '@vibench/protocol';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
if (process.argv.includes('--skills')) {
 await skillsProbe();
 process.exit(process.exitCode ?? 0);
}
const root=resolve(import.meta.dirname,'../../../tmp/2026-10-09-codex-p2',`driver-${Date.now()}`);
const began=Date.now();
const rssSamples:number[]=[];
await mkdir(`${root}/home`,{recursive:true});await mkdir(`${root}/repo`);
await symlink(`${homedir()}/.codex/auth.json`,`${root}/home/auth.json`);
process.env.CODEX_HOME=`${root}/home`;
Bun.spawnSync(['git','init','-q',`${root}/repo`]);
const events:DriverEvent[]=[];
const onEvent=(e:DriverEvent)=>{
 events.push(e);appendFileSync(`${root}/events.jsonl`,JSON.stringify(e)+'\n');
 if(e.type==='started') {
  const spawned=events.findLast(event=>event.type==='spawned');
  if(spawned?.type==='spawned')rssSamples.push(Number(Bun.spawnSync(['ps','-o','rss=','-p',String(spawned.pid)]).stdout.toString().trim()));
 }
};
const driver=new CodexDriver(()=>Bun.which('codex')!, (path,handlers)=>{
 const rpc=new StdioTransport(path,handlers);
 return {pid:rpc.pid,notification:method=>rpc.notification(method),respond:(id,response)=>{appendFileSync(`${root}/rpc.jsonl`,JSON.stringify({direction:'response',id,response})+'\n');return rpc.respond(id,response);},close:()=>rpc.close(),request:async(method,params,signal)=>{
  appendFileSync(`${root}/rpc.jsonl`,JSON.stringify({direction:'request',method,params})+'\n');
  const result=await rpc.request(method,params,signal);
  appendFileSync(`${root}/rpc.jsonl`,JSON.stringify({direction:'result',method,result:method==='account/read'?{authenticated:Boolean((result as {account?:unknown}).account)}:result})+'\n');return result;
 }};
});
const options={cwd:`${root}/repo`,permissions:'full' as const,planMode:false,model:'gpt-6.1-sol',effort:'low'};
let session:AgentSession|undefined;
async function wait(predicate:(e:DriverEvent)=>boolean,start=0){const deadline=Date.now()+120000;while(Date.now()<deadline){const e=events.slice(start).find(predicate);if(e)return e;await Bun.sleep(50);}throw Error('event timeout');}
const turnEnd=(e:DriverEvent)=>e.type==='message'&&e.message.method==='turn/completed';
async function main(){
try {
 const inspection=await driver.inspect(AbortSignal.timeout(25000));assert.ok(inspection.authenticated);console.log('inspection',inspection.models.length);
 session=await driver.create(options,onEvent);
 const started=events.find(e=>e.type==='started')!;if(started.type!=='started')throw Error();
 await session.send('  Run the shell command sleep 15, then say FIRST. Do not write any files.\n');
 await wait(e=>e.type==='message'&&e.message.method==='item/started'&&(e.message.params as any)?.item.type==='commandExecution');
 await session.send('  Also say STEERED after the sleep.\n');console.log('steer accepted');
 const from=events.length;await session.interrupt();await session.send('Reply exactly CONTINUED without tools.');await wait(turnEnd,from);await wait(e=>e.type==='message'&&e.message.method==='item/completed'&&(e.message.params as any)?.item.text?.includes('CONTINUED'),from);
 await session.stop();session=undefined;console.log('interrupt and continue, stopped');
 const before=events.length;session=await driver.resume({agent:'codex',agentSessionId:started.agentSessionId},options,onEvent);
 assert.equal(events.slice(before).find(e=>e.type==='started')?.agentSessionId,started.agentSessionId);
 await session.send('Reply exactly RESUMED.');await wait(turnEnd,before);await session.stop();session=undefined;
 // Plan question rejection uses interrupt then a message, exactly the chosen interaction.
 const pStart=events.length;session=await driver.create({...options,planMode:true},onEvent);
 await session.send('Ask me a language choice using request_user_input before planning a greeting CLI. Offer Python or JavaScript. Do not inspect files or write code.');
 const question=await wait(e=>e.type==='request',pStart);assert.equal(question.type,'request');
 const rejectedAt=events.length;await session.interrupt();await session.send('Use JavaScript. Produce the final implementation plan now, without more questions or writing code.');
 await wait(e=>e.type==='message'&&e.message.method==='item/completed'&&(e.message.params as any)?.item.type==='plan',rejectedAt);await wait(turnEnd,rejectedAt);
 await assert.rejects(session.answer((question as any).requestId,{answers:{}}));await session.stop();session=undefined;
 const files=Bun.spawnSync(['git','-C',`${root}/repo`,'status','--porcelain']).stdout.toString();assert.equal(files,'');
 const pids=events.filter(e=>e.type==='spawned').map(e=>e.pid);
 for(const pid of pids)assert.throws(()=>process.kill(pid,0));
 await writeFile(`${root}/result.json`,JSON.stringify({passed:true,version:inspection.version,model:options.model,effort:options.effort,root,events:events.length,elapsedMs:Date.now()-began,runnerRss:process.memoryUsage().rss,agentRssKiB: rssSamples,processesGone:pids},null,2));console.log('PASS',root);
}finally{await session?.stop();}}
await main().catch(e=>{console.error(e);process.exitCode=1;});

// Isolated fixtures establish visibility without exposing the user's real skill contents.
// Run with --skills [--out <directory>]; only auth is symlinked, never read or logged.
async function skillsProbe() {
 const outIndex=process.argv.indexOf('--out');
 const out=resolve(outIndex<0 ? `../../tmp/2026-11-07-reporter/rpt-herdr/probe-${Date.now()}` : process.argv[outIndex+1]!);
 const cwd=`${out}/repo`, home=`${out}/home`;
 await mkdir(home,{recursive:true});await mkdir(cwd,{recursive:true});
 await symlink(`${homedir()}/.codex/auth.json`,`${home}/auth.json`);
 Bun.spawnSync(['git','init','-q',cwd]);
 const names=['herdr','herdr-coordinator','rpt-visible-control'];
 for(const name of names) {
  const dir=`${cwd}/.agents/skills/${name}`;await mkdir(dir,{recursive:true});
  await writeFile(`${dir}/SKILL.md`,`---\nname: ${name}\ndescription: Harmless visibility probe fixture ${name}.\n---\nDo nothing.\n`);
 }
 const log=(value:unknown)=>appendFileSync(`${out}/rpc.jsonl`,JSON.stringify(value)+'\n');
 const pids:number[]=[], results:Record<string,unknown>={};
 let rpc:StdioTransport|undefined;
 let messages:any[]=[];
 const call=async(method:string,params:JsonObject):Promise<any>=>{
  log({direction:'request',method,params});
  const result=await rpc!.request(method,params);
  log({direction:'result',method,result});return result;
 };
 const connect=async()=>{
  await rpc?.close();messages=[];
  rpc=new StdioTransport(Bun.which('codex')!,{message(message){messages.push(message);log({direction:'notification',message});},exit(exit){log({exit});}},{CODEX_HOME:home});
  pids.push(rpc.pid);
  results.version=await call('initialize',{clientInfo:{name:'vibench_skill_probe',version:'1'},capabilities:{experimentalApi:true}});
  rpc.notification('initialized');
 };
 const disabled={'skills.config':names.slice(0,2).map(name=>({name,enabled:false}))};
 const params={cwd,model:'gpt-6.1-sol',approvalPolicy:'never',sandbox:'danger-full-access'};
 const visible=async(threadId:string)=>{
  const start=messages.length;
  await call('skills/list',{cwds:[cwd],threadId,forceReload:true});
  const turn=await call('turn/start',{threadId,input:[{type:'text',text:'Without using tools, list only skill names from your CURRENT available-skills instructions that match herdr, herdr-coordinator, or rpt-visible-control. Return a JSON array of the available names only. Ignore prior answers; inspect the current instructions.'}]});
  const deadline=Date.now()+120000;
  while(!messages.slice(start).some(m=>m.method==='turn/completed'&&m.params?.turn?.id===turn.turn.id)) {
   assert.ok(Date.now()<deadline,'skill probe turn timed out');await Bun.sleep(50);
  }
  const completed=messages.slice(start).find(m=>m.method==='turn/completed'&&m.params?.turn?.id===turn.turn.id);
  assert.equal(completed.params.turn.status,'completed');
  const answer=messages.slice(start).filter(m=>m.method==='item/completed'&&m.params?.item?.type==='agentMessage').map(m=>m.params.item.text).join('\n');
  const match=answer.match(/\[[\s\S]*?\]/);assert.ok(match,answer);
  assert.ok(!messages.slice(start).some(m=>m.method==='item/started'&&m.params?.item?.type==='commandExecution'),'probe must not use shell tools');
  return JSON.parse(match[0]) as string[];
 };
 try {
  await connect();
  const baseline=await call('thread/start',{...params,ephemeral:false});
  results.baseline=await visible(baseline.thread.id);
  assert.deepEqual([...new Set(results.baseline as string[])].sort(),[...names].sort());
  const opened=await call('thread/start',{...params,ephemeral:false,config:disabled});
  results.probe1=await visible(opened.thread.id);
  assert.deepEqual(results.probe1,['rpt-visible-control']);
  await connect();
  await call('thread/resume',{...params,threadId:opened.thread.id});
  results.probe2WithoutConfig=await visible(opened.thread.id);
  await connect();
  await call('thread/resume',{...params,threadId:opened.thread.id,config:disabled});
  results.probe2WithConfig=await visible(opened.thread.id);
  assert.deepEqual(results.probe2WithConfig,['rpt-visible-control']);
  await connect();
  const unknown=await call('thread/start',{...params,ephemeral:false,config:{'skills.config':[{name:'rpt-nonexistent-skill-59dcd06f',enabled:false}]}});
  results.probe3={accepted:true,visible:await visible(unknown.thread.id)};
  assert.deepEqual([...new Set((results.probe3 as {visible:string[]}).visible)].sort(),[...names].sort());
  results.passed=true;
 } catch(error) {
  results.error=error instanceof Error?{name:error.name,message:error.message}:String(error);
  log({error:results.error});console.error(error);process.exitCode=1;
 } finally {
  await rpc?.close();await unlink(`${home}/auth.json`);
  for(const pid of pids)assert.throws(()=>process.kill(pid,0));
  results.processesGone=pids;
  await writeFile(`${out}/result.json`,JSON.stringify(results,null,2));
  console.log(JSON.stringify({out,...results},null,2));
 }
}
