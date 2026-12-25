// Per-tab, hour-bounded counts. No session, origin, reason strings or request identifiers.
type EventName = '1006'|'429'|'rate_limited'|'capacity'|'timeout'|'ping'|'snapshot'|'asset'|'resume'|'network'|'receipt'|'ready';
export function metrics() {
  let changed = -Infinity, gap = -Infinity, last = 0;
  let lost: number | undefined;
  const hours = new Map<number, {counts: Record<string,number>; receipt:number[]; recovery:number[]}>();
  function sample(event: EventName, ms = 0, at=Date.now(), hidden=typeof document !== 'undefined' && document.hidden) {
    const h=Math.floor(at/3600000);
    if(!hours.has(h)){
      if(hours.size>=24) hours.delete(hours.keys().next().value!);
      hours.set(h,{counts:{},receipt:[],recovery:[]});
    }
    const bucket=hours.get(h)!;
    if(event==='network')changed=at;
    if(event==='resume'||(last&&at-last>90000))gap=at;
    last=at;
    const state=at-changed<15000?'network':at-gap<15000?'gap':hidden?'background':'foreground';
    const k=state+'/'+event;
    bucket.counts[k]=(bucket.counts[k]??0)+1;
    if(['1006','429','rate_limited','capacity','timeout'].includes(event))lost??=at;
    if(event==='ready'&&lost!==undefined){
      if(at>=lost)bucket.recovery.push(at-lost);
      lost=undefined;
    }
    if(event==='receipt'&&ms>=0)bucket.receipt.push(Math.round(ms));
    for(const a of [bucket.recovery,bucket.receipt])if(a.length>256)a.shift();
  }
  function stats(a:number[]){
    const s=[...a].sort((x,y)=>x-y);
    const at=(p:number)=>s[Math.ceil(s.length*p)-1]??null;
    return {n:s.length,p50:at(.5),p95:at(.95)};
  }
  const report=()=>Array.from(hours,([hour,b])=>({hour,counts:{...b.counts},receipt:stats(b.receipt),recovery:stats(b.recovery)}));
  return {sample,report};
}
export const linkMetrics=metrics();
