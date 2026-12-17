import { expect, test } from 'bun:test';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { FakeSdk } from './support/fake-sdk.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { createLogger } from '../src/log.ts';
const options={permissions: 'full' as const,cwd:'/tmp',planMode:false,systemAppend:'  device context\nunchanged '};
test('Claude appends the saved instructions on both create and resume without sending a user message',async()=>{
 for(const resume of [false,true]) {
  const sdk=new FakeSdk(); const driver=new SdkDriver(()=>process.execPath,createLogger('error'),'test',sdk.factory);
  const session=resume ? await driver.resume({agent:'claude',agentSessionId:'saved'},options,()=>{}) : await driver.create(options,()=>{});
  try { expect(sdk.options?.systemPrompt).toEqual({type:'preset',preset:'claude_code',append:options.systemAppend}); expect(sdk.inputs).toHaveLength(0); }
  finally {await session.stop();}
 }
});
test('Codex injects developerInstructions only at start; resume retains the original thread (R evidence)',async()=>{
 for(const resume of [false,true]) {
  const rpc=new FakeCodex(); const driver=new CodexDriver(()=>'/codex',rpc.factory);
  const session=resume ? await driver.resume({agent:'codex',agentSessionId:'thread-1'},options,()=>{}) : await driver.create(options,()=>{});
  try { const params=rpc.calls.find(c=>c.method===(resume?'thread/resume':'thread/start'))!.params;
   expect(params.developerInstructions).toBe(resume?undefined:options.systemAppend);
   expect(rpc.calls.some(c=>c.method==='turn/start')).toBe(false);
  } finally {await session.stop();}
 }
});
