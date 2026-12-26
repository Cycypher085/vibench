import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, rmSync, unlinkSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectCopy, editCopy } from '../src/project-copy.ts';
import { inbox } from '../src/consult-service.ts';

test('project mode is account scoped, read by default, and never edits the original', async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'mobile-copy-')));
  const file='src/example.js',initial='const count = 1;',device='1'.repeat(64);
  const grant=join(root,'grant.json');
  let now=1000;
  try{
    for(const dir of ['base','work']){
      mkdirSync(join(root,dir,'src'),{recursive:true});
      writeFileSync(join(root,dir,file),initial,{mode:0o600});
    }
    writeFileSync(grant,JSON.stringify({owner:device,revision:'a'.repeat(40),expires:3000,
      files:{[file]:createHash('sha256').update(initial).digest('hex')}}),{mode:0o600});
    const cp=new ProjectCopy(root,()=>now);
    const q=inbox(cp);
    const stub={models:[],model:'demo',start:async()=>{},close:async()=>{},cancel:async()=>{}};
    const view=async()=>await (await q.handle(stub,device,'snapshot',{})).json() as {generation:string;threadId:string;projectAccess:boolean;runs:{response?:string}[]};
    const snap=await view();
    expect(snap.projectAccess).toBe(true);
    const body={generation:snap.generation,threadId:snap.threadId,project:'status',text:'状态',requestId:crypto.randomUUID(),target:'codex'};
    expect((await q.handle(stub,'b'.repeat(64),'messages',body)).status).toBe(409);
    expect((await q.handle(stub,device,'messages',body)).status).toBe(200);
    expect((await view()).runs[0]?.response).toContain('隔离副本');
    expect(()=>cp.file(device,'../grant.json')).toThrow();
    const run=(req:string,when?:()=>void)=>{
      let n=0;
      return editCopy(cp,device,req,async()=>{
        if(n++===0)return JSON.stringify({op:'read',file});
        when?.();return JSON.stringify({op:'replace',file,before:'1',after:'2'});
      },new AbortController().signal);
    };
    expect(await run('看看')).toContain('只读');
    expect(cp.file(device,file).text).toBe(initial);
    await expect(run('修改副本：改为2',()=>{now=3000})).rejects.toThrow();
    now=1000;
    expect(await run('修改副本：改为2')).toContain('回读');
    expect(cp.file(device,file).text).toBe('const count = 2;');
    expect(readFileSync(join(root,'base',file),'utf8')).toBe(initial);
    expect(()=>cp.apply(device,file,initial,'error')).toThrow();
    unlinkSync(join(root,'work',file));symlinkSync(grant,join(root,'work',file));
    expect(()=>cp.file(device,file)).toThrow();
    unlinkSync(grant);expect(cp.enabled(device)).toBe(false);
  }finally{rmSync(root,{recursive:true,force:true})}
});
