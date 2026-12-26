import type { CompanionJournal, JournalEntry } from '@vibench/http';
import { ArrowLeft, ArrowUpRight, BookOpen, MapPin, Phone, TrainFront, NotebookPen, ChevronRight } from 'lucide-react';
import './journal.css';

type Props = {
  edition?: CompanionJournal;
  busy:boolean;
  note:string;
  local:string;
  open:(id:string)=>void;
  reload:()=>void;
  compose:(s:string)=>void;
};
const date=(at:number)=>new Date(at).toLocaleDateString('zh-CN',{month:'short',day:'numeric'});
const external={target:'_blank',rel:'noreferrer noopener'} as const;
const label=(row:JournalEntry)=>row.state==='writing'?'整理中':row.state==='partial'?'待补全':row.kind==='guide'?'行程':'笔记';

// An original cover. All illustration geometry stays in the page, including offline.
function NightRail({day}:{day:number}){
  return <svg className="night-rail" aria-hidden="true" viewBox="0 0 360 194" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="evening" x2="0" y2="1">
        <stop stopColor="#18122f"/><stop offset=".43" stopColor="#563e80"/>
        <stop offset=".69" stopColor="#ec9d93"/><stop offset=".8" stopColor="#624172"/><stop offset="1" stopColor="#201931"/>
      </linearGradient>
      <radialGradient id="afterglow"><stop stopColor="#ffc984" stopOpacity=".6"/><stop offset="1" stopColor="#ed9aa2" stopOpacity="0"/></radialGradient>
      <pattern id="rail-arch" patternUnits="userSpaceOnUse" width="32" height="44" y="133">
        <path fill="#181328" d="M0 0H32V44H29V23C29 2 3 2 3 23V44H0Z"/>
      </pattern>
    </defs>
    <rect width="360" height="194" fill="url(#evening)"/>
    <ellipse cx="271" cy="86" rx="115" ry="100" fill="url(#afterglow)"/>
    {Array.from({length:88},(_,i)=><circle key={i} cx={(i*89+day*7)%358} cy={(i*i*7+day*i)%113} r={i%7?.48:1} fill="#fff4d5" opacity={.32+(i%5)/7}/>)}
    <g stroke="#ffd9ac" fill="none">
      <circle cx="273" cy="73" r="45" opacity=".46" strokeWidth=".6"/>
      <circle cx="273" cy="73" r="50" opacity=".3" strokeWidth=".7" strokeDasharray="1 5"/>
      <path d="M149 116Q251 50 373 35M115 39L154 27 182 40 196 18" strokeWidth=".6" opacity=".52"/>
    </g>
    <path d="M295 44a35 35 0 1 0 12 40a31 31 0 0 1-12-40" fill="#ffe8ae"/>
    <g fill="#fff3bf"><path d="M277 56l1.8 9 8 2-8 2-1.8 9-2-9-8-2 8-2zM181 34l1 5 5 1-5 1-1 5-1-5-5-1 5-1z"/>
      <path d="M246 0l-45 32 6-6z" opacity=".85"/>
    </g>
    <path fill="#725789" d="M0 101L68 82 96 109 118 96 164 121 200 100 222 111 260 103 291 117 338 92 360 84V150H0"/>
    <path fill="#543860" d="M0 135L38 97 99 120 166 112 219 132 301 120 331 105 360 95V153H0"/>
    <path fill="#342743" d="M0 102L46 89 119 125 178 131 252 142 360 106V149H0"/>
    <path fill="#efb295" opacity=".48" d="M0 149H360L234 166H130Z"/>
    {Array.from({length:42},(_,i)=><path key={i} d={'M'+(i*53%360)+' '+(150+i%22)+'h'+(i%13+3)} stroke="#ffdea9" opacity=".5"/>)}
    <rect y="133" width="360" height="44" fill="url(#rail-arch)"/>
    <g className="night-train" transform="translate(0 0)">
      <path d="M118 133V121Q118 118 122 118H247L259 129V133Z" fill="#251831"/>
      <path d="M119 128H252" stroke="#af637a" strokeWidth="2"/>
      {Array.from({length:16},(_,i)=><rect key={i} x={122+i*8} y="121" width="5" height="4" fill="#ffda99"/>)}
      <path d="M250 123l4 4h-6v-4" fill="#fff0b6"/>
    </g>
    <path fill="#161126" d="M0 119L53 132 97 165 188 180 289 164 360 123V194H0"/>
    {Array.from({length:33},(_,i)=>{
      const x=i*12,y=110+60*Math.sin(Math.PI*i/30)+i%5*4;
      return <path key={i} d={'M'+x+' '+y+'l-9 29h6l-9 13h24l-9-13h6z'} fill="#161126"/>;
    })}
  </svg>;
}
export function Journal({edition,busy,note,local,open,reload,compose}:Props){
  const article=edition?.article, dateAt=edition?.editionAt || Date.now();
  if(note!=='index')return <div className="folio-view">
    <button className="back" onClick={()=>open('index')}><ArrowLeft/>全部手记</button>
    {!article ? <button onClick={reload}>{busy?'正在展开…':'未取到这一页 · 重试'}</button>:<>
      <small>{date(article.created)}  ·  {label(article)}</small>
      <h2>{article.title}</h2>
      {article.state==='writing'&&<p role="status">正在整理，你可以先去聊天。写好后这里会更新。</p>}
      {article.body.split('\n').map((raw,i)=>{
        const s=raw.trim().replace(/\*\*/g,'');
        if(!s)return null;
        if(/^#{1,4} /.test(s))return <h3 key={i}>{s.replace(/^#+ /,'')}</h3>;
        return /^\d\d:\d\d /.test(s)?<div className="day-stop" key={i}><time>{s.slice(0,5)}</time><span>{s.slice(5)}</span></div>:<p key={i}>{s}</p>;
      })}
      {article.places.length>0&&<h3>住处与目的地</h3>}
      {article.places.map(p=><article className="landmark" key={p.url}>
        {p.photo&&<figure><img src={'data:image/jpeg;base64,'+p.photo} alt={p.name+' · '+p.caption}/><figcaption>{p.caption}</figcaption></figure>}
        <strong>{p.name}</strong>
        {!p.photo&&<p className="hint">此次未取得官网图片</p>}
        <p>{p.address||'地址待核实'}</p>
        {p.phone?<a href={'tel:'+p.phone.replace(/[^\d+]/g,'')}><Phone/>{p.phone}</a>:<p>电话待核实</p>}
        <div>
          {p.address&&<a {...external} href={'https://maps.apple.com/?q='+encodeURIComponent(p.address)}><MapPin/>地图</a>}
          <a {...external} href={p.url}>官网<ArrowUpRight/></a>
          <small>{p.checked?date(p.checked)+' 查询':'尚未核实'}</small>
        </div>
      </article>)}
    </>}
  </div>;
  const now=new Date(dateAt),entries=edition?.entries??[];
  return <div className="folio-view">
    <div className="issue">
      <NightRail day={now.getDate()}/>
      <div className="mast"><small>✦　E C L I P S E</small><strong>星轨来信</strong>
        <span>{date(dateAt)}　{now.toLocaleDateString('zh-CN',{weekday:'long'})}</span>
      </div>
    </div>
    <div className="actions">
      <button onClick={()=>compose('请帮我整理成笔记：')}><NotebookPen/>整理笔记</button>
      <button onClick={()=>compose('帮我做一份旅行攻略，目的地是')}><TrainFront/>旅行攻略</button>
    </div>
    <div className="subhead">我的手记 <small>{entries.length+(local?1:0)}</small></div>
    {entries.map(row=><button key={row.id} className="entry" onClick={()=>open(row.id)}>
      <BookOpen/><span>{row.title}<small>{date(row.created)}　·　{label(row)}</small></span><ChevronRight/>
    </button>)}
    {local&&<details><summary>随手记 · 当前窗口</summary><p>{local}</p></details>}
    {!entries.length&&!local&&<p className="hint">{busy?'正在取回手记…':edition?'把一段想法发给我，我来整理。':'连接 Mac 后可以查看手记。'}</p>}
    <div className="subhead">{edition?.editionAt?'本期选读':'星刊选读'} <button onClick={reload}>刷新</button></div>
    {edition?.news.map((item,i)=><a key={item.url} className="cutting" {...external} href={item.url}>
      <div className={'print ink-'+(i%5)} aria-hidden="true"><i/><b>0{i+1}</b></div>
      <div><small>{item.section}　·　{date(item.published)}</small>
        <strong>{item.summary||item.title}</strong><span>{item.source} <ArrowUpRight/></span>
      </div>
    </a>)}
    {!edition?.news.length&&<p>{busy?'正在取回本期内容…':'暂时没有核实过的新文章。'}</p>}
  </div>;
}
