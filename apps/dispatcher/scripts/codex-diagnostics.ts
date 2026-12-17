// Opt-in real CLI diagnostics. No account data is logged; authentication is reused by symlink.
import assert from 'node:assert/strict';
import {mkdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {CodexDriver} from '../src/agents/codex/driver.ts';
import {initialize} from '../src/agents/codex/handshake.ts';
import {StdioTransport,RpcError} from '../src/agents/codex/transport.ts';
import type {DriverEvent} from '../src/agents/interface.ts';
const root=resolve(import.meta.dirname,'../../../tmp/2026-10-09-codex-p2',`diagnostics-${Date.now()}`);
mkdirSync(root,{recursive:true});mkdirSync(`${root}/empty`);mkdirSync(`${root}/home`);mkdirSync(`${root}/repo`);
symlinkSync(`${homedir()}/.codex/auth.json`,`${root}/home/auth.json`);
Bun.spawnSync(['git','init','-q',`${root}/repo`]);
const path=Bun.which('codex')!;
const options={permissions:'full' as const,cwd:`${root}/repo`,planMode:false,model:'gpt-6.1-sol',effort:'low'};
const facts:Record<string,unknown>={};
async function main(){
 process.env.CODEX_HOME=`${root}/empty`;
 const driver=new CodexDriver(()=>path);
 const noauth=await driver.inspect(AbortSignal.timeout(25000));assert.equal(noauth.authenticated,false);
 await assert.rejects(driver.create(options,()=>{}),{code:'agent_not_authenticated'});facts.unauthenticated=true;
 process.env.CODEX_HOME=`${root}/home`;
 await assert.rejects(driver.create({...options,model:'nonexistent'},()=>{}),{code:'model_unavailable'});
 await assert.rejects(driver.create({...options,effort:'maximum'},()=>{}),{code:'effort_unsupported'});
 facts.invalidConfiguration=true;
 const rpc=new StdioTransport(path,{message:()=>{},exit:()=>{}});
 try {
  facts.version=await initialize(rpc);
  const thread=await rpc.request('thread/start',{cwd:options.cwd,model:options.model,approvalPolicy:'never',sandbox:'danger-full-access',config:{model_reasoning_effort:'low'}}) as {thread:{id:string}};
  for(const method of ['steer','interrupt']) {
   await assert.rejects(rpc.request(`turn/${method}`,{threadId:thread.thread.id,...(method==='steer'?{expectedTurnId:'absent',input:[{type:'text',text:'not accepted'}]}:{turnId:'absent'})}),error=>error instanceof RpcError&&error.code===-32600&&error.message===`no active turn to ${method}`);
  }
  facts.idleRejectionsVerified=true;
 }finally{await rpc.close();}
 const events:DriverEvent[]=[];let receivedQuestion=false;let session:Awaited<ReturnType<CodexDriver['create']>>;
 session=await driver.create(options,event=>{events.push(event);});
 try {
  await session.send('Use request_user_input to ask whether I prefer A or B. If the tool is unavailable in this mode, say DEFAULT_QUESTION_UNAVAILABLE and do nothing else.');
  const deadline=Date.now()+90000;
  while(!events.some(e=>e.type==='message'&&e.message.method==='turn/completed')) {
   const question=events.find(e=>e.type==='request');
   if(question?.type==='request'&&!receivedQuestion){receivedQuestion=true;const qs=question.input.questions as {id:string}[];await session.answer(question.requestId,{answers:Object.fromEntries(qs.map(q=>[q.id,{answers:['A']}]))});}
   if(Date.now()>deadline)throw Error('default-mode question experiment timed out');await Bun.sleep(50);
  }
  facts.defaultModeStructuredQuestion=receivedQuestion;
 }finally{await session.stop();}
 writeFileSync(`${root}/events.jsonl`,events.map(e=>JSON.stringify(e)).join('\n'));
 facts.passed=true;writeFileSync(`${root}/result.json`,JSON.stringify(facts,null,2));console.log(root,facts);
}
await main().catch(error=>{console.error(error);process.exitCode=1;});
