import { createInterface } from 'node:readline';

const output=(message:unknown)=>process.stdout.write(JSON.stringify(message)+'\n');
for await(const line of createInterface({input:process.stdin})) {
  const request=JSON.parse(line);
  if(request.id===undefined)continue;
  let result:unknown={};
  if(request.method==='initialize')result={userAgent:'fixture/future'};
  if(request.method==='getAuthStatus')result={authMethod:'chatgpt',authToken:null,requiresOpenaiAuth:true};
  if(request.method==='accountSession/list')result={activeSessionId:null,sessions:[]};
  if(request.method==='account/read')result={account:{type:'chatgpt'},requiresOpenaiAuth:true};
  if(request.method==='thread/start')result={thread:{id:'thread-1'},model:'model',modelProvider:'openai',reasoningEffort:null,cwd:'/tmp'};
  if(request.method==='turn/start')result={turn:{id:'turn-1',status:'inProgress'}};
  output({id:request.id,result});
  if(request.method==='turn/start')setTimeout(()=>output({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'completed'},private:'do-not-display'}}),10);
}
