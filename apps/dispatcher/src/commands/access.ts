import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { vibenchPaths } from '@vibench/home';
import { PROTOCOL_VERSION, type CommandPayload } from '@vibench/protocol';
import { downloadBinary } from '../download.ts';
import { CommandError } from '../errors.ts';
import { labelBinary, resolveVersion } from '../version.ts';

/**
 * home is HOME (~/.ssh/authorized_keys); everything else of Vibench's is under vibenchHome. Only tests set where the
 * host keys are and what reads them: both differ from one macOS to the next.
 */
interface AccessEnvironment { home: string; vibenchHome: string; serverUrl?: string; executable?: string; hostKeyDirectory?: string; sshKeygen?: string }
/** What a grant line lets in: this key, through the gate binary, with the policy under this Vibench home. */
interface Grant { key: string; binary: string; vibenchHome: string }
export function shellQuote(value: string): string { return "'"+value.replaceAll("'","'\\''")+"'"; }
function validateId(id: string) { if(!/^[A-Za-z0-9_-]+$/.test(id))throw new CommandError('access_denied','Invalid device id'); }
function publicKey(key: string): string {
  if(!/^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)) [A-Za-z0-9+/]+={0,3}(?: [^\r\n]*)?$/.test(key))throw new CommandError('access_denied','Invalid SSH public key');
  return key.split(' ').slice(0,2).join(' ');
}
function writePrivate(path: string, text: string, mode=0o600) {
  const temp=path+'.'+randomUUID();writeFileSync(temp,text,{mode});renameSync(temp,path);
}
/** Replaces the grant line of deviceId with one for grant, or only removes it without a grant. */
export function updateAuthorizedKeys(home: string, deviceId: string, grant?: Grant) {
  validateId(deviceId);
  const normalized=grant===undefined?undefined:publicKey(grant.key);
  const dir=join(home,'.ssh'),file=join(dir,'authorized_keys');
  if(!existsSync(dir))mkdirSync(dir,{recursive:true,mode:0o700});
  const before=existsSync(file)?readFileSync(file,'utf8'):'';
  // Match the complete final comment, never a substring of another device or a user's key.
  const after=before.split(/(?<=\n)/).filter(line=>line.trimEnd().split(/\s+/).at(-1)!==`vibench:${deviceId}`).join('');
  let line='';
  if(grant && normalized){
    if(!grant.binary || /[\r\n\0]/.test(grant.binary))throw new CommandError('access_denied','Invalid gate binary path');
    if(!isAbsolute(grant.vibenchHome) || /[\r\n\0]/.test(grant.vibenchHome))throw new CommandError('access_denied','Invalid Vibench home');
    const command=`${shellQuote(grant.binary)} ssh-gate --device ${deviceId} --vibench-home ${shellQuote(grant.vibenchHome)}`.replaceAll('\\','\\\\').replaceAll('"','\\"');
    line=`restrict,command="${command}" ${normalized} vibench:${deviceId}\n`;
  }
  writePrivate(file,after+(line && after && !after.endsWith('\n')?'\n':'')+line);
}
export async function configureAccess(payload: CommandPayload<'access.configure'>, env: AccessEnvironment) {
  const dir=vibenchPaths(env.vibenchHome).ssh;mkdirSync(dir,{recursive:true,mode:0o700});
  const blocks:string[]=[],keys:string[]=[];
  for(const master of payload.masters){
    validateId(master.deviceId);
    const m=/^([A-Za-z0-9_][A-Za-z0-9_.-]*)@([A-Za-z0-9][A-Za-z0-9.-]*)(?::([0-9]{1,5}))?$/.exec(master.sshTarget);
    if(!m || Number(m[3]??22)<1 || Number(m[3]??22)>65535)throw new CommandError('access_denied','Invalid SSH target');
    const alias=`vibench-${master.deviceId}`;
    for(const key of master.hostKeys)keys.push(`${alias} ${publicKey(key)}`);
    const quote=(path:string)=>'"'+path.replaceAll('\\','\\\\').replaceAll('"','\\"')+'"';
    blocks.push(`Host ${alias}\n  HostName ${m[2]}\n  User ${m[1]}\n  Port ${m[3]??22}\n  HostKeyAlias ${alias}\n  IdentityFile ${quote(join(dir,'id_ed25519'))}\n  UserKnownHostsFile ${quote(join(dir,'known_hosts'))}\n  GlobalKnownHostsFile /dev/null\n  StrictHostKeyChecking yes\n  IdentitiesOnly yes\n  IdentityAgent none\n  BatchMode yes\n  ConnectTimeout 3\n  RequestTTY no\n  ClearAllForwardings yes\n`);
  }
  writePrivate(join(dir,'known_hosts'),keys.length?keys.join('\n')+'\n':'');writePrivate(join(dir,'config'),blocks.join('\n'));return {};
}
export async function syncAccess(payload: CommandPayload<'access.sync'>,env: AccessEnvironment) {
  const dir=vibenchPaths(env.vibenchHome).sshGate;mkdirSync(dir,{recursive:true,mode:0o700});
  const gitPath=Bun.which('git');if(!gitPath)throw new CommandError('access_denied','git is not installed');
  writePrivate(join(dir,'allow.json'),JSON.stringify({roots:payload.roots,gitPath})+'\n');return {};
}
/** DSA keys go before the format check, which refuses them: macOS 15's ssh-keygen still reads one, macOS 26's does not. */
function readHostKeys(directory='/etc/ssh',keygen='/usr/bin/ssh-keygen'): string[] {
  return readdirSync(directory).filter(name=>/^ssh_host_.*_key\.pub$/.test(name)).filter(name=>Bun.spawnSync([keygen,'-lf',join(directory,name)]).exitCode===0)
    .map(name=>readFileSync(join(directory,name),'utf8').trim()).filter(key=>!key.startsWith('ssh-dss ')).map(key=>publicKey(key));
}
async function installGate(env: AccessEnvironment): Promise<string> {
  const paths=vibenchPaths(env.vibenchHome);mkdirSync(paths.bin,{recursive:true,mode:0o700});const dest=paths.dispatcherBin;
  const executable=env.executable??(import.meta.dirname.startsWith('/$bunfs/')?process.execPath:undefined);
  const temp=dest+'.'+randomUUID();
  // The gate carries its version (<binary>.version): the copied executable's, or the one the download says.
  let version: string | null = null;
  if(executable){if(executable===dest)return dest;copyFileSync(executable,temp);version=resolveVersion(executable,'')||null;}
  else {
    if(!env.serverUrl)throw new CommandError('access_denied','Server URL missing for gate download');
    const download = await downloadBinary(env.serverUrl, PROTOCOL_VERSION);
    writeFileSync(temp,download.bytes,{mode:0o700});version=download.version;
  }
  chmodSync(temp,0o700);renameSync(temp,dest);labelBinary(dest,version);return dest;
}
export async function authorizeAccess(payload: CommandPayload<'access.authorize'>,env: AccessEnvironment) {
  validateId(payload.deviceId);publicKey(payload.publicKey);
  const hostKeys=readHostKeys(env.hostKeyDirectory,env.sshKeygen);if(!hostKeys.length)throw new CommandError('access_denied','No usable SSH host keys');
  const binary=await installGate(env);
  await syncAccess(payload,env);
  const hooks=join(vibenchPaths(env.vibenchHome).sshGate,'hooks');mkdirSync(hooks,{recursive:true,mode:0o700});
  writePrivate(join(hooks,'pre-receive'),`#!/bin/sh\nexec ${shellQuote(binary)} ssh-gate pre-receive --vibench-home ${shellQuote(env.vibenchHome)}\n`,0o700);
  updateAuthorizedKeys(env.home,payload.deviceId,{key:payload.publicKey,binary,vibenchHome:env.vibenchHome});return {hostKeys};
}
export async function revokeAccess(payload: CommandPayload<'access.revoke'>,env: AccessEnvironment) {
  updateAuthorizedKeys(env.home,payload.deviceId);return {};
}
