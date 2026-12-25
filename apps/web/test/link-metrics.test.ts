import {expect,it} from 'vitest';
import {metrics} from '../src/lib/tunnel/metrics.ts';
it('separates observable network, offline time and pressure, caps history',()=>{
  const m=metrics();
  m.sample('1006',0,100,false);m.sample('ready',0,120,false);
  m.sample('network',0,150,true);m.sample('429',0,160,true);m.sample('rate_limited',0,20000,true);
  m.sample('capacity',0,24000,false);m.sample('timeout',0,145000,false);
  for(const ms of [40,10,60])m.sample('receipt',ms,146000,false);
  const h=m.report()[0]!;
  expect(h.receipt).toEqual({n:3,p50:40,p95:60});expect(h.recovery.p50).toBe(20);
  for(const k of ['network/429','background/rate_limited','foreground/capacity','gap/timeout','foreground/1006'])expect(h.counts[k]).toBe(1);
  for(let i=1;i<35;i++)m.sample('ping',0,i*3600000);
  expect(m.report().length).toBe(24);
});
