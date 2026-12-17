import { appendFileSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { resolveVibenchHome, vibenchPaths } from '@vibench/home';

export interface GatePolicy { roots: string[]; gitPath: string; home: string; hooks: string }
function deny(): never { throw new Error('access_denied: command or path is not permitted'); }

/** A deliberately small lexer. No expansion, operators, double quotes or shell evaluation. */
function splitCommand(command: string): string[] {
  const words: string[]=[];let word='',quoted=false,started=false;
  for(let i=0;i<command.length;i++) {
    const c=command[i]!;
    if(c==="'"){ quoted=!quoted;started=true;continue; }
    if(!quoted && c==='\\'){ const next=command[++i];if(!next || /[\r\n\0]/.test(next))deny();word+=next;started=true;continue; }
    if(/[\r\n\0]/.test(c))deny();
    if(!quoted && /\s/.test(c)){if(started){words.push(word);word='';started=false;}continue;}
    if(!quoted && /["`$;&|<>()[\]{}*?!]/.test(c))deny();
    word+=c;started=true;
  }
  if(quoted)deny();if(started)words.push(word);return words;
}
function allowedPath(path: string, policy: GatePolicy, exact: boolean): string {
  if(!path || (path.startsWith('~') && !path.startsWith('~/')))deny();
  const expanded=path.startsWith('~/')?join(policy.home,path.slice(2)):resolve(policy.home,path);
  const real=realpathSync(expanded);
  if(!policy.roots.some(root=>{const canonical=realpathSync(root);return real===canonical || (!exact && real.startsWith(canonical+sep));}))deny();
  return real+(path.endsWith('/')?'/':'');
}
export function gateCommand(command: string, policy: GatePolicy): {ping?: true; argv?: string[]} {
  const args=splitCommand(command);
  if(args.length===2 && args[0]==='vibench-gate' && args[1]==='ping')return {ping:true};
  if(args.length===2 && ['git-upload-pack','git-receive-pack'].includes(args[0]!)){
    const path=allowedPath(args[1]!,policy,true).replace(/\/$/,'');
    const flags=args[0]==='git-receive-pack'?['-c','receive.denyDeletes=true','-c','receive.denyNonFastForwards=true','-c','receive.denyCurrentBranch=refuse','-c',`core.hooksPath=${policy.hooks}`]:[];
    return {argv:[policy.gitPath,...flags,args[0]!.slice(4),path]};
  }
  if(args[0]!=='rsync' || args[1]!=='--server' || args[2]!=='--sender')deny();
  const dot=args.indexOf('.',3);if(dot<4 || dot===args.length-1)deny();
  // Exact option sequences captured by R. Unknown combinations fail closed.
  const sampledOptions = new Set([
    '-g -l -o -p -D -r -t --dirs',
    '-g -l -o -p -D -r -t -v --dirs',
    '-g -l -o -p -D -r -t -v -z --dirs',
    '-r --dirs',
    '-logDtpre.iLsfxCIvu',
    '-vlogDtpre.iLsfxCIvu',
    '-vlogDtprze.iLsfxCIvu',
    '-re.iLsfxCIvu',
  ]);
  if (!sampledOptions.has(args.slice(3,dot).join(' '))) deny();
  return {argv:['/usr/bin/rsync',...args.slice(1,dot+1),...args.slice(dot+1).map(p=>allowedPath(p,policy,false))]};
}
export function checkRefs(input: string): boolean {
  const lines=input.trim().split('\n');
  return lines.length>0 && lines.every(line=>{
    const match=/^([0-9a-f]{40}|[0-9a-f]{64}) ([0-9a-f]{40}|[0-9a-f]{64}) (refs\/heads\/vibench\/[^\s]+)$/.exec(line);
    return Boolean(match && match[1]!.length===match[2]!.length && !/^0+$/.test(match[2]!));
  });
}
export async function runGate(argv: string[]): Promise<number> {
  const option=(name: string)=>{const index=argv.indexOf(name);return index<0?undefined:argv[index+1]!;};
  // --home is for isolated real-sshd verification; production forced commands omit it.
  const home=option('--home')??homedir();
  // Grant lines written before the Vibench home (P1) have no --vibench-home: theirs is ~/.vibench.
  const vibenchHome=option('--vibench-home')??resolveVibenchHome({},home);
  if(!isAbsolute(vibenchHome)){process.stderr.write('access_denied\n');return 1;}
  const dir=vibenchPaths(vibenchHome).sshGate;
  try {
    if(argv[0]==='pre-receive')return checkRefs(await new Response(Bun.stdin.stream()).text())?0:1;
    const device=argv[argv.indexOf('--device')+1];if(!argv.includes('--device') || !/^[A-Za-z0-9_-]+$/.test(device??''))deny();
    const stored=JSON.parse(readFileSync(join(dir,'allow.json'),'utf8'));
    if(!Array.isArray(stored.roots) || typeof stored.gitPath!=='string' || !stored.gitPath.startsWith('/'))deny();
    const action=gateCommand(process.env.SSH_ORIGINAL_COMMAND??'',{...stored,home,hooks:join(dir,'hooks')});
    if(action.ping){process.stdout.write('ok\n');return 0;}
    const proc=Bun.spawn(action.argv!,{stdin:'inherit',stdout:'inherit',stderr:'inherit'});
    return await proc.exited;
  } catch(error) {
    mkdirSync(dir,{recursive:true,mode:0o700});
    appendFileSync(join(dir,'gate.log'),JSON.stringify({at:new Date().toISOString(),command:process.env.SSH_ORIGINAL_COMMAND??'',error:String(error)})+'\n',{mode:0o600});
    process.stderr.write('access_denied\n');return 1;
  }
}
