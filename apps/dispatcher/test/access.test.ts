import { afterEach, beforeEach, expect, test } from 'bun:test';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, statSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateCommand, checkRefs, runGate } from '../src/ssh-gate.ts';
import { configureAccess, updateAuthorizedKeys } from '../src/commands/access.ts';
// home is HOME (~/.ssh lives there); vh is the Vibench home, deliberately not <home>/.vibench.
let home: string, root: string, vh: string;
beforeEach(() => { home=realpathSync(mkdtempSync(join(tmpdir(),'vibench-access-'))); root=join(home,'repo');mkdirSync(root);writeFileSync(join(root,'file'),'yes');symlinkSync(home,join(root,'escape'));vh=join(home,'vibench home'); });
afterEach(()=>rmSync(home,{recursive:true,force:true}));
// Real public keys made for this test. macOS 26's ssh-keygen can neither make nor read a DSA one.
const DSA='ssh-dss AAAAB3NzaC1kc3MAAACBAL1SPoWo3V8pp3QBgN82OztqYymxLNzUIBSy7t0tOwSurLsQJY14TArHN/HhDQN8a1dN5CCPmX9QyJssh6OR38aIjz6xugjYjE7jhJMlcm+ZvITqdG+0ftFi5lIqfeLbRAAuFJNqkUz/y+v66z65Bz7s1b8M/+pI+xM1JzQ/eHwdAAAAFQCGZhUDvdcb2153crLvBHdCVkW0BQAAAIAaDt0dldnvx8M0hgSd2unMGxdxJj60cwuwkQd+BBgQ77MYsuyaiQrZN9XoeDqijfn4QeQn/EsfCkwZwUGMKjUW2zF5cRVruZlRVl6P9K9SkJ3kf+xYZvm1tDNAAvSf7D0fhSQ1IWrZTzhTAl9jocatdO9+uwsvMDCI9PgA2BfKgQAAAIAZWgdslVZX7+nSkIXUBqYyjjI5E+gzYjPlEjgcayyFSgi7vh1qkxXyXy8B5H0CWGIX7g16zuKF0clk4z2Eb0YNQB8GJQZ9LJrWoJr8M0Q3QR9yG8NI7uYnKlnEHFpFUkAb3ZdgyiYxbtK/3J7g9PMm2AvCaQdbt+VLo0XiHZDCxw==';
const ED25519='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA3nXO9OC5a/kjQA1SZiWTk60zDhOeDmuShEl/CMvx/h';
/** Host keys that are not this Mac's. The stand-in for ssh-keygen reads every key, as macOS 15's reads a DSA one. */
function hostKeys(keys: Record<string,string>={dsa:DSA,ed25519:ED25519},sshKeygen='/usr/bin/true'){
 const hostKeyDirectory=mkdtempSync(join(home,'etc-ssh-'));
 for(const [type,key] of Object.entries(keys))writeFileSync(join(hostKeyDirectory,`ssh_host_${type}_key.pub`),`${key} root@master\n`);
 return {hostKeyDirectory,sshKeygen};
}
const policy=()=>({roots:[root],gitPath:'/usr/bin/git',home,hooks:join(home,'hooks')});
test('gate permits ping and exact git roots, enforcing receive configuration',()=>{
 expect(gateCommand('vibench-gate ping',policy())).toEqual({ping:true});
 expect(gateCommand(`git-upload-pack '${root}'`,policy()).argv).toEqual(['/usr/bin/git','upload-pack',root]);
 const argv=gateCommand(`git-receive-pack '${root}'`,policy()).argv!;
 expect(argv).toContain('receive.denyNonFastForwards=true');expect(argv).toContain('receive.denyDeletes=true');expect(argv).toContain('receive.denyCurrentBranch=refuse');
});
test.each(['','ls','bash -c whoami','vibench-gate ping; ls','git-upload-pack /etc','git-upload-pack /etc extra','rsync --server -r . /etc','rsync --server --sender -L . ROOT','rsync --server --sender -lkogDtpre.iLsfxCIvu . ROOT','rsync --server --sender -s . ROOT','rsync --server --sender --protect-args . ROOT','rsync --server --sender --secluded-args . ROOT','rsync --server --sender --files-from=/etc/passwd . ROOT','rsync --server --sender -r . ROOT/escape/','rsync --server --sender -r . ROOT /etc','rsync --server --sender -r . ROOT/../','git-upload-pack "ROOT"'])('rejects %s',(command)=>{expect(()=>gateCommand(command.replaceAll('ROOT',root),policy())).toThrow();});
test.each(['-g -l -o -p -D -r -t --dirs','-vlogDtprze.iLsfxCIvu','-r --dirs','-re.iLsfxCIvu'])('accepts sampled rsync options %s',(flags)=>{
 expect(gateCommand(`rsync --server --sender ${flags} . '${root}/'`,policy()).argv?.[0]).toBe('/usr/bin/rsync');
});
test('resolves relative and tilde paths and escaped spaces without a shell',()=>{
 writeFileSync(join(root,'space file'),'yes');
 for(const path of ['repo/file','~/repo/file',`${root}/space\\ file`]) expect(gateCommand(`rsync --server --sender -r --dirs . ${path}`,policy()).argv?.at(-1)).toStartWith(root);
});
test('pre-receive refuses deletes, other refs and malformed input',()=>{
 const a='a'.repeat(40), b='b'.repeat(40),zero='0'.repeat(40);
 expect(checkRefs(`${zero} ${a} refs/heads/vibench/x\n`)).toBe(true);
 for(const line of [`${a} ${zero} refs/heads/vibench/x`,`${a} ${b} refs/heads/main`,`${a} ${b} refs/tags/vibench/x`,'bad',''])expect(checkRefs(line)).toBe(false);
});
test('authorized_keys create append replace revoke preserve unrelated bytes and permissions',()=>{
 const key='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFake';
 const grant=(k=key)=>({key:k,binary:'/bin/gate',vibenchHome:vh});
 updateAuthorizedKeys(home,'sub',grant());
 const file=join(home,'.ssh/authorized_keys');expect(statSync(join(home,'.ssh')).mode&0o777).toBe(0o700);expect(statSync(file).mode&0o777).toBe(0o600);
 writeFileSync(file,'# user line\n'+readFileSync(file,'utf8'));
 updateAuthorizedKeys(home,'other',grant());updateAuthorizedKeys(home,'sub',grant(key+'2'));
 expect(readFileSync(file,'utf8').match(/vibench:sub/g)?.length).toBe(1);
 updateAuthorizedKeys(home,'sub');updateAuthorizedKeys(home,'other');expect(readFileSync(file,'utf8')).toBe('# user line\n');
 expect(()=>updateAuthorizedKeys(home,'bad\ncommand',grant())).toThrow();
 expect(()=>updateAuthorizedKeys(home,'sub',grant(key+'\nmalicious'))).toThrow();
 expect(()=>updateAuthorizedKeys(home,'sub',{...grant(),vibenchHome:'/tmp/a\nb'})).toThrow();
 expect(()=>updateAuthorizedKeys(home,'sub',{...grant(),vibenchHome:'relative/home'})).toThrow();
});
test('the forced command names the Vibench home, quoted for the shell sshd runs it with',()=>{
 const key='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFake',odd=join(home,`it's "here"`);
 updateAuthorizedKeys(home,'sub',{key,binary:'/bin/gate',vibenchHome:odd});
 const line=readFileSync(join(home,'.ssh/authorized_keys'),'utf8');
 const command=/command="((?:[^"\\]|\\.)*)"/.exec(line)![1]!.replace(/\\(.)/g,'$1');
 expect(command).toBe(`'/bin/gate' ssh-gate --device sub --vibench-home '${odd.replaceAll("'","'\\''")}'`);
 // What the shell hands the gate: the path as it is.
 const argv=Bun.spawnSync(['/bin/sh','-c',command.replace("'/bin/gate'",`'${process.execPath}' -e 'console.log(JSON.stringify(process.argv.slice(1)))'`)]).stdout.toString();
 expect(JSON.parse(argv)).toEqual(['ssh-gate','--device','sub','--vibench-home',odd]);
});
test('configure creates isolated strict SSH aliases under the Vibench home and pins host keys',async()=>{
 await configureAccess({masters:[{deviceId:'main',sshTarget:'user@host.local:2222',hostKeys:['ssh-ed25519 AAAA']}]},{home,vibenchHome:vh});
 const config=readFileSync(join(vh,'ssh/config'),'utf8');expect(config).toContain('Host vibench-main');expect(config).toContain('StrictHostKeyChecking yes');expect(config).toContain('Port 2222');expect(config).toContain('IdentitiesOnly yes');
 expect(config).toContain(`IdentityFile "${join(vh,'ssh/id_ed25519')}"`);expect(config).toContain(`UserKnownHostsFile "${join(vh,'ssh/known_hosts')}"`);
 expect(readFileSync(join(vh,'ssh/known_hosts'),'utf8')).toBe('vibench-main ssh-ed25519 AAAA\n');
 await configureAccess({masters:[]},{home,vibenchHome:vh});expect(readFileSync(join(vh,'ssh/known_hosts'),'utf8')).toBe('');
 expect(existsSync(join(home,'.vibench'))).toBe(false);
});

test('master probes use isolated SSH config; an empty repository is readable',async()=>{
 const {deviceCheck}=await import('../src/commands/checks.ts');
 const bin=join(home,'bin');mkdirSync(bin);
 writeFileSync(join(bin,'git'),'#!/bin/sh\ncase "$1" in -c) exit 0;; *) echo test;; esac\n',{mode:0o700});
 writeFileSync(join(bin,'ssh'),'#!/bin/sh\necho ok\n',{mode:0o700});
 const result=await deviceCheck({masters:[{deviceId:'main',repos:[root]}]},{home,vibenchHome:vh,path:bin,claudeProxy:'none'});
 expect(result.items.find(i=>i.id==='master:main:ssh')?.status).toBe('pass');
 expect(result.items.find(i=>i.id===`master:main:repo:${root}`)?.status).toBe('pass');
});

test('unknown rsync option combinations are rejected even when each flag is otherwise safe',()=>{
 expect(()=>gateCommand(`rsync --server --sender -rr . '${root}'`,policy())).toThrow();
});

test('source authorize downloads a checksum-verified gate and writes the hook before granting access',async()=>{
 const {authorizeAccess}=await import('../src/commands/access.ts');
 const {createHash}=await import('node:crypto');const bytes=Buffer.from('fixture executable');
 const server=Bun.serve({port:0,fetch:()=>new Response(bytes,{headers:{'X-Vibench-Protocol':String(PROTOCOL_VERSION),'X-Vibench-Sha256':createHash('sha256').update(bytes).digest('hex')}})});
 try{
  const result=await authorizeAccess({deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]},{home,vibenchHome:vh,serverUrl:server.url.toString(),...hostKeys()});
  expect(result.hostKeys).toEqual([ED25519]);
  const binary=join(vh,'bin/vibench-dispatcher');
  expect(readFileSync(binary)).toEqual(bytes);
  expect(readFileSync(join(vh,'ssh-gate/hooks/pre-receive'),'utf8')).toBe(`#!/bin/sh\nexec '${binary}' ssh-gate pre-receive --vibench-home '${vh}'\n`);
  expect(readFileSync(join(vh,'ssh-gate/allow.json'),'utf8')).toContain('gitPath');
  expect(readFileSync(join(home,'.ssh/authorized_keys'),'utf8')).toContain(`command="'${binary}' ssh-gate --device sub --vibench-home '${vh}'"`);
  expect(existsSync(join(home,'.vibench'))).toBe(false);
 }finally{server.stop(true);}
});
test.each(['/usr/bin/true','/usr/bin/ssh-keygen'])('a DSA host key is left out, whether or not %s reads it',async(keygen)=>{
 const {authorizeAccess}=await import('../src/commands/access.ts');
 const env={home,vibenchHome:vh,executable:join(root,'file')},grant={deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]};
 expect((await authorizeAccess(grant,{...env,...hostKeys(undefined,keygen)})).hostKeys).toEqual([ED25519]);
 await expect(authorizeAccess(grant,{...env,...hostKeys({dsa:DSA},keygen)})).rejects.toThrow('No usable SSH host keys');
});
test('a host key ssh-keygen cannot read is left out; one it reads in another format still stops the grant',async()=>{
 const {authorizeAccess}=await import('../src/commands/access.ts');
 const env={home,vibenchHome:vh,executable:join(root,'file')},grant={deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]};
 const keys={dsa:DSA,ed25519:ED25519,rsa:'ssh-rsa not/a key'};
 await expect(authorizeAccess(grant,{...env,...hostKeys({...keys,rsa:'ssh-other AAAA'})})).rejects.toThrow('Invalid SSH public key');
 expect(existsSync(join(home,'.ssh/authorized_keys'))).toBe(false);
 expect((await authorizeAccess(grant,{...env,...hostKeys(keys,'/usr/bin/ssh-keygen')})).hostKeys).toEqual([ED25519]);
});
test('bad download cannot install a key',async()=>{
 const {authorizeAccess}=await import('../src/commands/access.ts');const {existsSync}=await import('node:fs');
 const server=Bun.serve({port:0,fetch:()=>new Response('bad',{headers:{'X-Vibench-Protocol':String(PROTOCOL_VERSION),'X-Vibench-Sha256':'bad'}})});
 try{await expect(authorizeAccess({deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]},{home,vibenchHome:vh,serverUrl:server.url.toString(),...hostKeys()})).rejects.toThrow('checksum');expect(existsSync(join(home,'.ssh/authorized_keys'))).toBe(false);}finally{server.stop(true);}
});
test('runGate reads the policy under --vibench-home; old grant lines without it read ~/.vibench/ssh-gate',async()=>{
 const policyIn=(dir:string)=>{mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'allow.json'),JSON.stringify({roots:[root],gitPath:'/usr/bin/git'}));};
 const saved=process.env.SSH_ORIGINAL_COMMAND;process.env.SSH_ORIGINAL_COMMAND='vibench-gate ping';
 try{
  policyIn(join(vh,'ssh-gate'));
  expect(await runGate(['--device','sub','--home',home,'--vibench-home',vh])).toBe(0);
  // An old grant: no --vibench-home, so ~/.vibench of HOME, which has no policy yet. The denial is logged there.
  expect(await runGate(['--device','sub','--home',home])).toBe(1);
  expect(readFileSync(join(home,'.vibench/ssh-gate/gate.log'),'utf8')).toContain('allow.json');
  policyIn(join(home,'.vibench/ssh-gate'));
  expect(await runGate(['--device','sub','--home',home])).toBe(0);
  expect(await runGate(['--device','sub','--home',home,'--vibench-home','relative/vh'])).toBe(1);
  expect(existsSync(join(home,'relative'))).toBe(false);
 }finally{if(saved===undefined)delete process.env.SSH_ORIGINAL_COMMAND;else process.env.SSH_ORIGINAL_COMMAND=saved;}
});
test('the gate it installs carries its version: the one the download says, or none',async()=>{
 const {authorizeAccess}=await import('../src/commands/access.ts');
 const {createHash}=await import('node:crypto');const bytes=Buffer.from('fixture executable');
 let version:string|null='0.16.0-local.202611131200';
 const server=Bun.serve({port:0,fetch:()=>new Response(bytes,{headers:{'X-Vibench-Protocol':String(PROTOCOL_VERSION),'X-Vibench-Sha256':createHash('sha256').update(bytes).digest('hex'),...(version===null?{}:{'X-Vibench-Version':version})}})});
 try{
  const label=join(vh,'bin/vibench-dispatcher.version');
  await authorizeAccess({deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]},{home,vibenchHome:vh,serverUrl:server.url.toString(),...hostKeys()});
  expect(readFileSync(label,'utf8')).toBe('0.16.0-local.202611131200\n');
  version=null;
  await authorizeAccess({deviceId:'sub',publicKey:'ssh-ed25519 AAAA',roots:[root]},{home,vibenchHome:vh,serverUrl:server.url.toString(),...hostKeys()});
  expect(existsSync(label)).toBe(false);
 }finally{server.stop(true);}
});
