// Run after compiling: mise exec -- bun deploy/test/dispatcher-isolation.bun.ts [binary] [report-dir]
// Real compiled dispatchers, protocol-valid peers, no Agent calls or production state.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FakeServer } from '../../apps/dispatcher/test/support/fake-server.ts';
import { DiskEventStore } from '../../apps/dispatcher/src/event-store.ts';
import { EventLog } from '../../apps/dispatcher/src/event-log.ts';
const binary=resolve(process.argv[2]??'apps/dispatcher/dist/vibench-dispatcher');
const out=resolve(process.argv[3]??'tmp/dispatcher-isolation');mkdirSync(out,{recursive:true});
const root=realpathSync(mkdtempSync(join(tmpdir(),'vibench-dispatcher-isolation-')));
const log={info(){},warn(){},error(){},debug(){}};
const processes:ReturnType<typeof Bun.spawn>[]=[];
const peers=[FakeServer.start({token:'isolation-a',autoAck:false}),FakeServer.start({token:'isolation-b',autoAck:false})];
const sides=['a','b'].map((name,index)=>{
 const dir=join(root,name);mkdirSync(dir);const state=join(dir,'state');const events=new EventLog(new DiskEventStore(join(state,'sessions'),log));
 const session='isolation-'+name;events.begin(session);events.append(session,'session.started',{cwd:dir,agent:'claude',agentSessionId:'native-'+name,transcriptPath:join(dir,'native.jsonl')});
 events.append(session,'session.message',{message:{type:'assistant',message:{content:[{type:'text',text:'private-'+name}]}}});
 const config=join(dir,'dispatcher.toml');
 writeFileSync(config,[['server_url',peers[index].url],['token',peers[index].token],['dispatcher_id','dsp_same_identity'],['state_dir',state],['worktree_root',join(dir,'worktrees')],['claude_path',join(dir,'no-claude')],['codex_path',join(dir,'no-codex')]].map(([k,v])=>`${k} = ${JSON.stringify(v)}`).join('\n'));
 return {name,dir,state,session,config};
});
function start(index:number){
 const env={...process.env};for(const key of Object.keys(env)) if(/^(VIBENCH_|CLAUDE|VITEST|npm_|pnpm_)/.test(key)) delete env[key];delete env.NODE_OPTIONS;delete env.NODE_PATH;
 const child=Bun.spawn([binary,'--config',sides[index].config],{cwd:sides[index].dir,env,stdout:Bun.file(join(out,`dispatcher-${index}-${processes.length}.log`)),stderr:Bun.file(join(out,`dispatcher-${index}-${processes.length}.err.log`))});processes.push(child);return child;
}
async function run(){
 let a=start(0);const b=start(1);
 for(let i=0;i<2;i++) await peers[i].waitForEvent(sides[i].session,'session.ended');
 for(let i=0;i<2;i++) assert.ok(peers[i].events.every(e=>e.sessionId===sides[i].session));
 const beforeB=readFileSync(join(sides[1].state,'sessions',sides[1].session+'.jsonl'),'utf8');const countB=peers[1].events.length;
 peers[0].stored.clear();peers[0].disconnect();await peers[0].waitFor(()=>peers[0].connections>=2,'A reconnect');
 assert.equal(peers[1].events.length,countB);assert.equal(b.exitCode,null);
 a.kill('SIGKILL');await a.exited;peers[0].stored.clear();a=start(0);await peers[0].waitFor(()=>peers[0].connections>=3,'A restart');await peers[0].waitFor(()=>peers[0].events.length>=6,'A replay');
 assert.equal(readFileSync(join(sides[1].state,'sessions',sides[1].session+'.jsonl'),'utf8'),beforeB);assert.equal(peers[1].events.length,countB);
 assert.ok(peers[0].events.every(e=>e.sessionId===sides[0].session));assert.ok(peers[1].events.every(e=>e.sessionId===sides[1].session));
 const repo=join(root,'project');mkdirSync(repo);const git=(args:string[])=>{const r=Bun.spawnSync(['git',...args],{cwd:repo});assert.equal(r.exitCode,0,r.stderr.toString());};
 git(['init','-b','main']);git(['config','user.name','Test']);git(['config','user.email','test@example.invalid']);writeFileSync(join(repo,'seed'),'x');git(['add','.']);git(['commit','-qm','seed']);
 const paths=[];
 for(let i=0;i<2;i++) {const result=await peers[i].command('worktree.create',c=>{c.payload={repoPath:repo,name:'task',branch:'isolation-'+i,baseRef:'main'};});assert.equal(result.ok,true);const path=(result as any).payload.path;assert.ok(path.startsWith(join(sides[i].dir,'worktrees')));paths.push(path);}
 assert.notEqual(paths[0],paths[1]);
 peers[0].ack(sides[0].session,3);await peers[0].waitFor(()=>!existsSync(join(sides[0].state,'sessions',sides[0].session+'.jsonl')),'A ack cleanup');
 assert.ok(existsSync(join(sides[1].state,'sessions',sides[1].session+'.jsonl')));
 assert.equal(readFileSync(join(sides[1].state,'sessions',sides[1].session+'.jsonl'),'utf8'),beforeB);
 const report={passed:true,sameDispatcherIdentity:true,servers:peers.map(p=>p.url),sessions:sides.map(s=>s.session),replayA:true,unmodifiedB:true,worktreePaths:paths,foreignEvents:0,foreignLost:0,violations:peers.map(p=>p.violations)};
 assert.deepEqual(report.violations,[[],[]]);writeFileSync(join(out,'dispatcher-isolation.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
try {await run();} finally {for(const child of processes) if(child.exitCode===null) child.kill('SIGTERM');await Promise.all(processes.map(p=>p.exited));for(const peer of peers)peer.stop();rmSync(root,{recursive:true,force:true});writeFileSync(join(out,'dispatcher-cleanup.json'),JSON.stringify({pids:processes.map(p=>p.pid),exitCodes:processes.map(p=>p.exitCode),temporaryRootRemoved:!existsSync(root)},null,2));}
