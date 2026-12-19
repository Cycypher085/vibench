import { hostname } from 'node:os';
import { VERSION } from './version.ts';
import { existsSync, mkdirSync, readFileSync, realpathSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import type { Hello } from '@vibench/protocol';
import type { Config } from './config.ts';

export async function ensureSshKey(sshDir: string): Promise<string> {
  mkdirSync(sshDir,{recursive:true,mode:0o700});
  const path=join(sshDir,'id_ed25519');
  if(!existsSync(path)) {
    const process=Bun.spawn(['ssh-keygen','-q','-t','ed25519','-N','','-f',path],{stdout:'pipe',stderr:'pipe'});
    const error=await new Response(process.stderr).text();
    if(await process.exited!==0) throw new Error(`SSH key generation failed: ${error}`);
  }
  chmodSync(path,0o600);
  if(!existsSync(`${path}.pub`)) {
    const process=Bun.spawn(['ssh-keygen','-y','-f',path],{stdout:'pipe',stderr:'pipe'});
    const publicKey=await new Response(process.stdout).text();
    if(await process.exited!==0) throw new Error('Cannot read SSH public key');
    return publicKey.trim();
  }
  return readFileSync(`${path}.pub`,'utf8').trim();
}

export function dispatcherIdentity(config: Config, sshPublicKey?: string): Hello['dispatcher'] {
  const proxy=config.claudeProxy;
  const claudeProxy=proxy==='none'?'none':new URL(proxy).origin;
  return {id:config.dispatcherId,name:config.dispatcherName,version:VERSION,os:process.platform,arch:process.arch,
    hostname:hostname(),home:realpathSync(config.home),vibenchHome:config.vibenchHome,sshPublicKey,claudeProxy,autoUpdate:config.autoUpdate??false};
}
