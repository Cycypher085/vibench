import {memo} from 'react';
import type {CompanionView} from '@vibench/http';

// Rebuild the ornament from two bounded values. No markup, CSS or URLs from a model.
export const Edition=memo(function Edition({style,seed}:NonNullable<CompanionView['edition']>){
  const marks=Array.from({length:32},(_,i)=>{
    const n=(seed+13*i)*7919%104729;
    const x=i%2? 362+n%42 : n%50;
    const y=(n*23)%784;
    return style==='bloom'?
      <path key={i} d="M0 0 Q-9 -6 -3 -18 L0 -15 L3 -18 Q11 -7 0 0Z"
        transform={'translate('+x+' '+y+') rotate('+n%360+') scale('+(0.35+n%8/12)+')'} />:
      style==='atlas'?<path key={i} transform={'translate('+x+' '+y+') scale('+(0.3+n%9/10)+')'} d="M0 -5 Q0 0 4 0 Q0 0 0 5 Q0 0 -4 0 Q0 0 0 -5"/>:
      <path key={i} d={'M'+x+' '+y+'l45 -22 -40 25z'}/>;
  });
  return <svg aria-hidden="true" className="edition" preserveAspectRatio="none" viewBox="0 0 400 800" fill="currentColor">
    <g opacity=".46">{marks}</g>
    {style==='atlas'?<g fill="none" stroke="currentColor" strokeWidth=".6" opacity=".54" transform={'rotate('+(seed%42-21)+' 205 181)'}>
      {[175,184,191].map(r=><ellipse key={r} cx="205" cy="181" rx={r} ry={r*0.78} strokeDasharray={r===184?'1 5':'none'}/>)}
      <path d="M0 105 Q190 320 400 168 M16 400 Q5 540 26 707"/>
    </g>:style==='bloom'?<g fill="none" stroke="currentColor" opacity=".35" strokeWidth=".8">
      <path d="M-12 357 Q21 282 12 185 T99 23 M404 422 Q332 373 409 202 M-15 720 Q29 644 9 565"/>
      <path d="M10 334q-12 -28 14 -43q-2 26 -14 43M385 398q-27 -6 -39 -32q32 8 39 32"/>
    </g>:<path opacity=".2" d="M0 82 L260 0H122L0 50ZM400 210L280 267L400 230ZM0 706L330 641L0 727Z"/>}
  </svg>;
});
