import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {join} from 'node:path';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {Stack} from '../src/stack.ts';
import {Api} from '../src/api.ts';
import {CODEX_CONFIG} from '../src/codex.ts';
import {waitFor} from '../src/wait.ts';
import {e2eSelection} from '../src/selection.ts';
it.skipIf(!e2eSelection().codex)('Codex stack preflight, explicit snapshot, native transcript archive and cleanup',async()=>{
 const controlDir=mkdtempSync(join(tmpdir(),'vibench-codex-stack-control-'));
 const stateFile=join(controlDir,'stack.json');
 const stack=await Stack.start({codex:true,stateFile});
 const logDir=stack.state().logDir;
 try {
  expect(existsSync(stateFile)).toBe(true);
  expect(JSON.parse(readFileSync(stateFile,'utf8')).root).toBe(stack.state().root);
  const state=stack.state();const api=new Api(state.serverUrl!,state.root);await api.login(state.username!,state.password!);
  const directory:any=await stack.inspectAgents();expect(directory.agents.find((a:any)=>a.agent==='codex').inspection.authenticated).toBe(true);
  const project=await api.addProject(stack.newRepo('codex'),'dsp_stack');
  const {issue}=await api.createIssue(project.id,{title:'stack Codex',description:'  Reply exactly STACK_OK.\n'});
  const started=await stack.startAgent(issue.id,CODEX_CONFIG);expect(started.startError).toBeNull();
  await waitFor('stack Codex completes',async()=> (await api.items(started.issue.session!.id)).some(i=>i.kind==='turn_end'),{timeoutMs:60000});
  const checked=await promisify(execFile)(process.execPath,[resolve(import.meta.dirname,'../scripts/stack.ts'),'check-transcripts','--agent','codex'],{env:{...process.env,VIBENCH_STACK_STATE:stateFile}});
  expect(checked.stdout).toContain('全部通过');
  expect(checked.stdout).toContain('codex');
  await expect(stack.startAgent(issue.id,CODEX_CONFIG)).rejects.toThrow('issue_not_editable');
 }finally {
  await stack.shutdown('Codex stack test');
  const stateRemoved=!existsSync(stateFile);
  rmSync(controlDir,{recursive:true,force:true});
  expect(stateRemoved).toBe(true);
 }
 expect(existsSync(join(logDir,'codex-sessions'))).toBe(true);
},120000);
