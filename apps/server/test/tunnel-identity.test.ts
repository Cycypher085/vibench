import {DatabaseSync} from 'node:sqlite';
import {it,expect} from '@vibench/test-kit';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync,cpSync,mkdirSync,symlinkSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {acquireOwner,saveRegistration} from '../src/relay/state.ts';
import {loadNoiseIdentity} from '../src/relay/identity.ts';
it('identity is private, stable, canonical and restored with database/registration under owner lock',()=>{
 const dir=mkdtempSync(join(tmpdir(),'noise-'));const restored=join(dir,'restored');let owner=acquireOwner(dir);
 try {const first=loadNoiseIdentity(dir);expect(first.privateKey.length).toBe(32);expect(statSync(join(dir,'noise-key.json')).mode&0o777).toBe(0o600);expect(statSync(dir).mode&0o777).toBe(0o700);
 expect(loadNoiseIdentity(dir)).toEqual(first);expect(()=>acquireOwner(dir)).toThrow('state_busy');
 saveRegistration(dir,{schema:1,relayUrl:'ws://127.0.0.1/ws',hostId:'rh_'+'a'.repeat(43),credential:'rc_'+'b'.repeat(43),enabled:false,membership:'joined',generation:1});
 const db=new DatabaseSync(join(dir,'business.sqlite'));db.exec("CREATE TABLE identity_test(value TEXT); INSERT INTO identity_test VALUES ('retained'); VACUUM INTO '"+join(dir,'business-backup.sqlite')+"'");db.close();
 owner.close();mkdirSync(restored);cpSync(join(dir,'business-backup.sqlite'),join(restored,'business.sqlite'));const restoredDb=new DatabaseSync(join(restored,'business.sqlite'));expect(restoredDb.prepare('SELECT value FROM identity_test').get()?.value).toBe('retained');restoredDb.close();for(const file of ['noise-key.json','registration.json','noise-identity-established'])cpSync(join(dir,file),join(restored,file));owner=acquireOwner(restored);expect(loadNoiseIdentity(restored)).toEqual(first);
 const path=join(restored,'noise-key.json'),valid=readFileSync(path,'utf8');const value=JSON.parse(valid);value.publicKey='A'.repeat(43);writeFileSync(path,JSON.stringify(value));expect(()=>loadNoiseIdentity(restored)).toThrow();expect(readFileSync(path,'utf8')).toBe(JSON.stringify(value));
 writeFileSync(path,'broken');expect(()=>loadNoiseIdentity(restored)).toThrow();expect(readFileSync(path,'utf8')).toBe('broken');
 }finally{owner.close();rmSync(dir,{recursive:true,force:true});}
});
it('deleted established key never rotates after leave',()=>{
 const dir=mkdtempSync(join(tmpdir(),'noise-'));const owner=acquireOwner(dir);
 try {loadNoiseIdentity(dir);rmSync(join(dir,'noise-key.json'));expect(()=>loadNoiseIdentity(dir)).toThrow('missing_noise_identity');saveRegistration(dir,null);expect(()=>loadNoiseIdentity(dir)).toThrow('missing_noise_identity');}finally{owner.close();rmSync(dir,{recursive:true,force:true});}
});

it('dangling identity symlink is rejected without overwriting it',()=>{
 const dir=mkdtempSync(join(tmpdir(),'noise-'));const owner=acquireOwner(dir);
 try {const path=join(dir,'noise-key.json');symlinkSync(join(dir,'missing'),path);expect(()=>loadNoiseIdentity(dir)).toThrow('invalid_noise_identity');expect(lstatSync(path).isSymbolicLink()).toBe(true);}finally{owner.close();rmSync(dir,{recursive:true,force:true});}
});

it('a key written before a crash is kept and marked; a loosened mode is refused without rewriting', async () => {
  const { chmodSync, existsSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'noise-'));
  const owner = acquireOwner(dir);
  try {
    const first = loadNoiseIdentity(dir);
    rmSync(join(dir, 'noise-identity-established'));
    expect(loadNoiseIdentity(dir)).toEqual(first);
    expect(existsSync(join(dir, 'noise-identity-established'))).toBe(true);
    const before = readFileSync(join(dir, 'noise-key.json'), 'utf8');
    chmodSync(join(dir, 'noise-key.json'), 0o644);
    expect(() => loadNoiseIdentity(dir)).toThrow('invalid_noise_identity');
    expect(readFileSync(join(dir, 'noise-key.json'), 'utf8')).toBe(before);
    expect(statSync(join(dir, 'noise-key.json')).mode & 0o777).toBe(0o644);
  } finally {
    owner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
