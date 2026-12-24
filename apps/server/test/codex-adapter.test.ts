import {expect,it} from '@vibench/test-kit';
import {readFileSync} from 'node:fs';
import {codexAdapter as adapter} from '../src/agents/codex/adapter.ts';
import type { SessionEvent } from '@vibench/sessions';
import {type CodexDeclined,composeReply} from '@vibench/prompts';
/** Why Codex is told a request is declined (@vibench/prompts). */
const declined=(why:CodexDeclined)=>composeReply({kind:'declined',agent:'codex',why});
const context={agentSessionId:'root',interruptPending:false,resumed:false};
const derive=(message:any)=>adapter.deriveView({kind:'event',name:'session.message',sessionId:'s',seq:1,ts:'2026-10-09T00:00:00Z',payload:{message}} as SessionEvent,context);
it('maps real completed output and plan without treating user echoes, deltas or child turns as main output',()=>{
 const frames=JSON.parse(readFileSync(new URL('./fixtures/codex/real-turns.json',import.meta.url),'utf8'));
 const plans=frames.filter((m:any)=>m.method==='item/completed'&&m.params.item.type==='plan');expect(plans.length).toBeGreaterThan(0);
 for(const frame of plans){frame.params.threadId='root';expect(derive(frame).planCandidate?.text).toBe(frame.params.item.text);}
 for(const type of ['userMessage','reasoning'])expect(derive({method:'item/completed',params:{threadId:'root',item:{id:'x',type,text:'echo'}}}).items).toEqual([]);
 expect(derive({method:'turn/completed',params:{threadId:'child',turn:{id:'child-turn',status:'completed'}}}).turnActive).toBeUndefined();
 expect(derive({method:'item/agentMessage/delta',params:{threadId:'root',delta:'partial'}}).items).toEqual([]);
});
it('preserves plan whitespace, records reroute, and only successful turns permit plan promotion',()=>{
 expect(derive({method:'item/completed',params:{threadId:'root',turnId:'t',item:{id:'p',type:'plan',text:'  # Plan\n\n'}}}).planCandidate).toEqual({id:'p',turnId:'t',text:'  # Plan\n\n'});
 expect(derive({method:'model/rerouted',params:{threadId:'root',fromModel:'a',toModel:'b',reason:'capacity'}})).toMatchObject({observedModel:'b',items:[{data:{kind:'assistant_text'}}]});
 for(const status of ['completed','failed','interrupted'])expect(derive({method:'turn/completed',params:{threadId:'root',turn:{id:'t',status,error:{message:'bad'}}}})).toMatchObject({turnActive:false,completedTurn:{id:'t',successful:status==='completed'}});
});
it('question IDs, nonblocking, exact custom answers; incomplete, secret, and forbidden custom answers rejected',()=>{
 const input={isBlocking:false,questions:[{id:'a',header:'same',question:'A?',isOther:true,isSecret:false,options:[{label:'X'}]},{id:'b',header:'same',question:'B?',isOther:false,isSecret:false,options:[{label:'Y'}]}]};
 const body=adapter.readRequest('item/tool/requestUserInput',input);expect(body).toMatchObject({kind:'question',questions:[{id:'a',isBlocking:false},{id:'b',isBlocking:false}]});
 const request:any={kind:'request',requestId:'r',toolName:'item/tool/requestUserInput',input,request:body,state:'pending'};
 expect(()=>adapter.answerQuestion(request,{answers:[{question:'a',labels:[],custom:'  a,b\n'}]})).toThrow();
 expect(adapter.answerQuestion(request,{answers:[{question:'a',labels:[],custom:'  a,b\n'},{question:'b',labels:['Y']}]})).toEqual({type:'respond',response:{answers:{a:{answers:['  a,b\n']},b:{answers:['Y']}}}});
 expect(adapter.answerQuestion(request,{answers:[],comment:'  整体想法\n'})).toMatchObject({type:'interrupt_then_message',origin:'question_answer'});
 expect(adapter.readRequest('item/tool/requestUserInput',{questions:[{...input.questions[0],isSecret:true}]})).toMatchObject({kind:'other',unsupportedReason:expect.any(String)});
 expect(()=>adapter.answerQuestion(request,{answers:[{question:'a',labels:['X']},{question:'b',labels:[],custom:'no'}]})).toThrow();
});
it('malformed native question is rejected as an RPC error, while secret cancellation uses empty answers',()=>{
 const malformed:any={toolName:'item/tool/requestUserInput',input:{},request:adapter.readRequest('item/tool/requestUserInput',{})};
 expect(adapter.declineRequest(malformed,'invalid')).toMatchObject({type:'respond',response:{$error:{code:-32602}}});
 const secret:any={...malformed,input:{questions:[{id:'q',isSecret:true}]}};
 expect(adapter.declineRequest(secret,'secret')).toEqual({type:'respond',response:{answers:{}}});
});

// Characterization of the view and request parsing, kept while the Codex modules are restructured.
const empty={items:[],toolResults:[],cancelledRequests:[],detachedRequests:[]};
const lifecycle=(name:string,payload:unknown,viewContext=context)=>adapter.deriveView({kind:'event',name,sessionId:'s',seq:1,ts:'2026-10-09T00:00:00Z',payload} as SessionEvent,viewContext);
it('maps native tool items exactly, by summary, state and output',()=>{
 const command={id:'c1',type:'commandExecution',command:'ls -la',status:'inProgress'};
 expect(derive({method:'item/started',params:{threadId:'root',turnId:'t',item:command}})).toEqual({...empty,retry:null,items:[{toolUseId:'c1',data:{kind:'tool_call',toolUseId:'c1',name:'commandExecution',summary:'ls -la',state:'running'},detail:{input:command}}]});
 const summary=(item:object)=>derive({method:'item/started',params:{item}}).items[0]?.data;
 expect(summary({id:'m',type:'mcpToolCall',tool:'search'})).toMatchObject({summary:'search'});
 expect(summary({id:'f',type:'fileChange'})).toMatchObject({summary:'fileChange'});
 expect(summary({id:'l',type:'commandExecution',command:'x'.repeat(300)})).toMatchObject({summary:'x'.repeat(200)});
 const result=(item:object)=>derive({method:'item/completed',params:{threadId:'root',turnId:'t',item:{id:'c1',type:'commandExecution',...item}}});
 expect(result({status:'completed',exitCode:0,aggregatedOutput:'ok'})).toEqual({...empty,toolResults:[{toolUseId:'c1',state:'done',result:{text:'ok',truncated:false}}]});
 for(const failure of [{status:'failed'},{status:'declined'},{status:'completed',exitCode:2}])expect(result(failure).toolResults[0]?.state).toBe('error');
 for(const done of [{status:'completed',exitCode:null},{status:'interrupted'}])expect(result(done).toolResults[0]?.state).toBe('done');
 expect(result({status:'completed'}).toolResults[0]?.result.text).toBe(JSON.stringify({id:'c1',type:'commandExecution',status:'completed'}));
 const long='y'.repeat(64*1024+1);
 expect(result({status:'completed',aggregatedOutput:long}).toolResults[0]?.result).toEqual({text:long.slice(0,64*1024),truncated:true});
 for(const item of [undefined,{id:7,type:'commandExecution'},{id:'c',type:null}])expect(derive({method:'item/started',params:{item}})).toEqual(empty);
});
it('maps native turns, text, reroutes and foreign threads exactly',()=>{
 expect(derive({method:'turn/started',params:{threadId:'root',turn:{id:'t'}}})).toEqual({...empty,turnActive:true,retry:null});
 expect(derive({method:'turn/started',params:{}})).toEqual({...empty,turnActive:true,retry:null});
 for(const params of [undefined,null,'text',{threadId:'child'}])expect(derive({method:'turn/started',params})).toEqual(empty);
 expect(derive({method:'turn/completed',params:{threadId:'root',turn:{id:'t',status:'failed',error:{message:'bad'}}}})).toEqual({...empty,turnActive:false,completedTurn:{id:'t',successful:false},items:[{data:{kind:'turn_end',subtype:'failed',outcome:'error',errorText:'bad'}}]});
 expect(derive({method:'turn/completed',params:{threadId:'root',turn:{id:'t',status:'interrupted',error:null}}}).items).toEqual([{data:{kind:'turn_end',subtype:'interrupted',outcome:'interrupted'}}]);
 expect(derive({method:'turn/completed',params:{threadId:'root',turn:{id:'t',status:'completed',error:{message:''}}}}).items).toEqual([{data:{kind:'turn_end',subtype:'completed',outcome:'completed'}}]);
 expect(derive({method:'turn/completed',params:{threadId:'root',turn:{status:'completed'}}})).toEqual(empty);
 expect(derive({method:'model/rerouted',params:{threadId:'root',fromModel:'a',toModel:'b',reason:'capacity'}})).toEqual({...empty,observedModel:'b',items:[{data:{kind:'assistant_text',text:'[模型已改道] a → b（capacity）'}}]});
 expect(derive({method:'model/rerouted',params:{threadId:'root',toModel:7}})).toEqual(empty);
 expect(derive({method:'item/started',params:{item:{id:'a',type:'agentMessage',text:'partial'}}})).toEqual({...empty,retry:null});
 expect(derive({method:'item/completed',params:{item:{id:'a',type:'agentMessage',text:7}}})).toEqual(empty);
 expect(derive({method:'item/completed',params:{item:{id:'p',type:'plan',text:'plan'}}})).toEqual({...empty,items:[{data:{kind:'assistant_text',text:'plan'}}]});
 expect(derive({method:'vibench/protocolError',params:{threadId:'root',problem:'bad',original:{}}})).toEqual(empty);
});
it('maps session lifecycle and requests exactly',()=>{
 expect(lifecycle('session.started',{agentSessionId:'root',cwd:'/tmp',model:'gpt'},{...context,resumed:true})).toEqual({...empty,observedModel:'gpt',items:[{data:{kind:'session_started',resumed:true,model:'gpt'}}]});
 expect(lifecycle('session.started',{agentSessionId:'root',cwd:'/tmp'}).items).toEqual([{data:{kind:'session_started',resumed:false}}]);
 for(const reason of ['lost','shutdown'])expect(lifecycle('session.ended',{reason}).items).toEqual([{data:{kind:'session_interrupted'}}]);
 expect(lifecycle('session.ended',{reason:'failed',exitCode:1,error:{message:'m',detail:'d'}}).items).toEqual([{data:{kind:'session_ended',reason:'failed',exitCode:1,errorText:'d',errorMessage:'m',errorDetail:'d'}}]);
 expect(lifecycle('session.ended',{reason:'failed',exitCode:null,error:{message:'m'}}).items).toEqual([{data:{kind:'session_ended',reason:'failed',exitCode:null,errorText:'m',errorMessage:'m'}}]);
 expect(lifecycle('session.ended',{reason:'stopped',exitCode:0}).items).toEqual([{data:{kind:'session_ended',reason:'stopped',exitCode:0}}]);
 expect(lifecycle('session.request_cancelled',{requestId:'a',reason:'shutdown'})).toEqual({...empty,detachedRequests:['a']});
 expect(lifecycle('session.request_cancelled',{requestId:'b',reason:'interrupted'})).toEqual({...empty,cancelledRequests:['b']});
 const input={threadId:'root',questions:[{id:'q',question:'Q?',options:[]}]};
 expect(lifecycle('session.request',{requestId:'r',toolUseId:'call',name:'item/tool/requestUserInput',input})).toEqual({...empty,retry:null,items:[{requestId:'r',toolUseId:'call',data:{kind:'request',requestId:'r',toolName:'item/tool/requestUserInput',input,request:adapter.readRequest('item/tool/requestUserInput',input),state:'pending'}}]});
 const reason=declined({kind:'unsupported_request',name:'item/fileChange/requestApproval'});
 expect(lifecycle('session.request',{requestId:'r',name:'item/fileChange/requestApproval',input:{}}).items).toEqual([
  {requestId:'r',data:{kind:'request',requestId:'r',toolName:'item/fileChange/requestApproval',input:{},request:{kind:'other',native:true,unsupportedReason:reason},state:'pending'}},
  {data:{kind:'assistant_text',text:`[请求未获支持] ${reason}`}},
 ]);
});
it('reads native questions as received and names each unsupported shape',()=>{
 const read=(input:object,name='item/tool/requestUserInput')=>adapter.readRequest(name,input as Record<string,unknown>);
 const option={label:'A',description:'first',extra:true};
 expect(read({isBlocking:true,questions:[{id:'q',header:'H',question:'Q?',isOther:false,options:[option]}]})).toEqual({kind:'question',native:true,questions:[{id:'q',header:'H',question:'Q?',options:[option],labels:['A'],multiSelect:false,allowCustom:false,isBlocking:true}]});
 for(const options of [undefined,null])expect(read({questions:[{id:'q',question:'Q?',options}]})).toEqual({kind:'question',native:true,questions:[{id:'q',header:undefined,question:'Q?',options:[],labels:[],multiSelect:false,allowCustom:true,isBlocking:true}]});
 const unsupported=(unsupportedReason:string)=>({kind:'other',native:true,unsupportedReason});
 expect(read({},'item/permissions/requestApproval')).toEqual(unsupported(declined({kind:'unsupported_request',name:'item/permissions/requestApproval'})));
 for(const questions of [undefined,[],'q'])expect(read({questions})).toEqual(unsupported(declined({kind:'question_format'})));
 expect(read({questions:[{id:'q',question:'Q?'},{id:'s',isSecret:1}]})).toEqual(unsupported(declined({kind:'secret_question'})));
 for(const question of [null,'q',{id:1,question:'Q?'},{id:'q'},{id:'q',question:'Q?',options:'A'}])expect(read({questions:[question]})).toEqual(unsupported(declined({kind:'question_format'})));
 expect(read({questions:[{id:'q',question:'Q?',options:[{label:1}]},null]})).toEqual(unsupported(declined({kind:'option_format'})));
 expect(read({questions:[{id:'q',question:'A?'},{id:'q',question:'B?'}]})).toEqual(unsupported(declined({kind:'duplicate_question_id'})));
});
it('declines each native request kind with its own cancellation',()=>{
 const decline=(toolName:string,input:Record<string,unknown>={})=>adapter.declineRequest({toolName,input} as any,'reason');
 expect(decline('item/tool/requestUserInput',{questions:[{id:'q'},{id:'s',isSecret:1}]})).toEqual({type:'respond',response:{answers:{}}});
 expect(decline('item/tool/requestUserInput',{questions:'bad'})).toEqual({type:'respond',response:{$error:{code:-32602,message:'reason'}}});
 for(const name of ['item/commandExecution/requestApproval','item/fileChange/requestApproval'])expect(decline(name)).toEqual({type:'respond',response:{decision:'cancel'}});
 expect(decline('mcpServer/elicitation/request')).toEqual({type:'respond',response:{action:'cancel',content:null,_meta:null}});
 expect(decline('future/request')).toEqual({type:'respond',response:{$error:{code:-32601,message:'reason'}}});
});
it('adapter and view depend on request parsing one way, without a runtime import cycle',()=>{
 const runtimeImports=(file:string)=>[...readFileSync(new URL(`../src/agents/codex/${file}`,import.meta.url),'utf8').matchAll(/^import (?!type )[^;]*? from '\.\/([\w-]+\.ts)';$/gm)].map(match=>match[1]).sort();
 expect(runtimeImports('adapter.ts')).toEqual(['quota.ts','requests.ts','view.ts']);
 expect(runtimeImports('quota.ts')).toEqual([]);
 expect(runtimeImports('view.ts')).toEqual(['requests.ts']);
 expect(runtimeImports('requests.ts')).toEqual([]);
});
