// Read the local control channel only. No remote probes, credentials or personal payloads.
import { setTimeout as delay } from 'node:timers/promises';
import { callManagement } from '../relay/rpc.ts';
import { openSync, writeSync, closeSync } from 'node:fs';
import type { RelayStatus } from '../relay/state.ts';

export function summarize(rows: Array<{at:number; online:boolean; active:boolean}>) {
  const gaps:number[] = [], recovery:number[] = [];
  let drops=0, offline=0, busy=0, start=0;
  for (const [i, r] of rows.entries()) {
    const prev=rows[i-1];
    if(prev) {
      const dt=r.at-prev.at;
      if(dt>90000 || dt<0) { gaps.push(dt); start=0; }
      else {
        if(prev.active) busy+=dt;
        if(!prev.online) offline+=dt;
        if(prev.online && !r.online){drops++; start=r.at;}
        if(start && r.online){recovery.push(r.at-start); start=0;}
      }
    }
  }
  return {samples:rows.length, drops, busy, offline, gaps, recovery};
}
if(import.meta.main){
  const [dir, file]=process.argv.slice(2);
  if(!dir || !file) throw Error('Expected state directory and new local file');
  const fd=openSync(file,'wx',0o600);
  const end=Date.now()+86400000;
  try{
    do{
      let online=false,active=false;
      try{
        const s=await callManagement(dir,{command:'status'}) as RelayStatus;
        online=s.connection==='connected';active=s.devices>0;
      }catch{}
      writeSync(fd,JSON.stringify({at:Date.now(),online,active})+'\n');
      await delay(Math.max(0,Math.min(60000,end-Date.now())));
    }while(Date.now()<end);
  }finally{closeSync(fd)}
}
