import {Edition} from './Edition.tsx';
import { linkMetrics } from '../../lib/tunnel/metrics.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  ChevronRight,
  CodeXml,
  History,
  KeyboardOff,
  MessageCircleMore,
  BookOpen,
  MoonStar,
  PenLine,
  Search,
  SendHorizontal,
  Sparkles,
  Users,
  X,
  SlidersHorizontal,
  ChevronDown,
} from 'lucide-react';
import type { CompanionMessage, CompanionAction, CompanionRun, CompanionTarget } from '@vibench/http';
import { api, companionHost as host, disconnectHere, hosted } from '@/app/runtime.ts';
import { settings, choose, scopeKey, canWrite, read, save, reconcileDraft, type Tab, type Theme } from './state.ts';
import { Journal } from './Journal.tsx';
import { Art, useAssets } from './Art.tsx';
import { WEB_BUILD } from '@/lib/web-build.ts';
import { API_VERSION } from '@vibench/connection/version';
import { localId } from '@/lib/local-id.ts';
import './mobile.css';
import { Orbit } from './Orbit.tsx';
import './orbit.css';
// UUID v4 on browsers without randomUUID, using the shared secure byte source.
function requestUuid() {
  const h = localId();
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    '4' + h.slice(13, 16),
    (8 + (parseInt(h[16]!, 16) & 3)).toString(16) + h.slice(17, 20),
    h.slice(20),
  ].join('-');
}
const base = 'console.v1/' + host + '/';
const labels: Record<string, string> = {
  running: '进行中',
  queued: '排队中',
  awaiting: '等你决定',
  done: '完成',
  cancelled: '已取消',
  failed: '未完成',
  stopping: '正在停止',
  timeout: '超时',
  open: '进行中',
  ended: '已结束',
  draft: '草稿',
  waiting: '等待中',
};
const stage = (s: string) => labels[s] ?? s;
const time = (ms: number) => new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
const active = (r: CompanionRun) => ['running', 'queued', 'awaiting'].includes(r.state);
const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好';
};
function useView(service: typeof api.companion, target: CompanionTarget, visible: boolean) {
  const errors=useRef(0);
  return useQuery({
    queryKey: ['mobile', host, target],
    enabled: visible,
    queryFn: async ({ signal }) => {
      linkMetrics.sample('snapshot');
      try {
        const view=await service.snapshot(target,signal);
        errors.current=0;
        return view;
      }
      catch(e){if(!signal.aborted)errors.current+=1;
        if((e as {status?:number})?.status===429)linkMetrics.sample('429');throw e}
    },
    retry: false,
    refetchInterval: (q) => {
      if(!visible)return false;
      if(q.state.status==='error')return Math.min(60000,5000*2**Math.min(4,errors.current));
      return q.state.data?.runs.some((r) => r.state === 'running' || r.state === 'queued') ? 2500 : 24000;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });
}
type Letter = {
  at?: number;
  id: string;
  text: string;
  generation?: string;
  thread?: string;
  state: 'local' | 'checking' | 'accepted' | 'rejected';
};
function expired(x:Letter,now:number){
  return !x.at || !Number.isSafeInteger(x.at) || x.at>now+5000 || now-x.at>=30*60*1000;
}
function outbox(k: string): Letter[] {
  try {
    const rows = JSON.parse(read(k) || '[]');
    return Array.isArray(rows) ? rows.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [];
  } catch {
    return [];
  }
}
type Sheet =
  'workspace' | 'inventory' | 'brief' | 'note' | 'task' | 'wait' | 'appearance' | 'run' | 'diagnostic' | 'pending' | 'disconnect' | 'cancel';
export default function Mobile({service = api.companion, connection = hosted.connection}: {
  service?: typeof api.companion; connection?: typeof hosted.connection;
} = {}) {
  const [tab, pick] = useState<Tab>(() => choose(location.search, read(base + 'tab'))),
    [theme, setTheme] = useState(() => settings(read('console.style', true)));
  const [expanded, expand] = useState(false),
    [search, find] = useState<string | null>(null),
    [clock, tick] = useState(Date.now);
  const [sheet, show] = useState<Sheet | null>(() =>
    new URLSearchParams(location.search).has('question') ? 'wait' : null,
  );
  const [selected, select] = useState(new URLSearchParams(location.search).get('question') || '');
  const [source, setSource] = useState<CompanionTarget>('assistant'),
    [keyboard, shrink] = useState(false),
    [tight, setTight] = useState(false),
    [short, setShort] = useState(() => window.innerHeight <= 480),
    [visible, see] = useState(!document.hidden);
  const [kind, taskKind] = useState<NonNullable<CompanionMessage['task']>>('draft');
  const [notice, tell] = useState('');
  const [project, filterProject] = useState(()=>read(base+'project'));
  const [scope,setScope]=useState<'consult'|'review'|'edit'>('consult');
  const [diagnostics,setDiagnostics]=useState<string[]>([]);
  const [online, network] = useState(navigator.onLine);
  const verifyAfter = useRef(0);
  const [connected, connect] = useState(() => connection?.state.status === 'connected');
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => tell(''), 5000);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    const el = modal.current;
    if (el && !el.open) el.showModal();
    return () => {
      el?.close();
    };
  }, [sheet]);
  useEffect(() => {
    function change() {
      linkMetrics.sample('network');
      verifyAfter.current = Date.now();
      network(navigator.onLine);
    }
    window.addEventListener('offline', change);
    window.addEventListener('online', change);
    return () => {
      window.removeEventListener('offline', change);
      window.removeEventListener('online', change);
    };
  }, []);
  const [, render] = useState(0),
    [notes, list] = useState(() => read(base + 'notes'));
  const finger = useRef<{ y: number; x: number; hero: boolean } | null>(null);
  const [entry,setEntry]=useState('index');
  const [orbitPage,setOrbitPage]=useState<'recent'|'notes'>('recent');
  const composing=useRef(false);
  const pinUntil=useRef(0);
  const inputBox = useRef<HTMLTextAreaElement>(null);
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null),
    bottom = useRef(true),
    mutex = useRef(new Set<CompanionTarget>());
  const live=visible && online && connected;
  const a = useView(service, 'assistant', live && (tab !== 'codex' || sheet === 'inventory' || (sheet==='run' && source==='assistant'))),
    c = useView(service, 'codex', live && (tab === 'codex' || sheet==='inventory' || sheet==='diagnostic' || (sheet==='run' && source==='codex')));
  const book=useQuery({
    queryKey:['mobile',host,'journal',a.data?.generation,entry],
    queryFn:({signal})=>service.journal(a.data!.generation,entry,signal),
    enabled:!!a.data && (tab==='device'||(tab==='assistant' && orbitPage==='notes' && !expanded && !keyboard)) && !sheet && live && typeof service.journal==='function',
    retry:false,refetchOnWindowFocus:false,staleTime:30000,gcTime:0,
    refetchInterval:q=>{
      const edition=q.state.data;
      if(!edition || q.state.error) return false;
      if(edition.article?.state==='writing'||edition.entries.some(e=>e.state==='writing'))return 10000;
      if(entry==='index'&&q.state.dataUpdateCount<5&&(!edition.editionAt||edition.news.some(n=>!n.summary)))return 20000;
      return false;
    },
  });
  const desk = useQuery({
    queryKey: ['mobile', host, 'desk'],
    queryFn: ({ signal }) => service.desk(signal),
    enabled: live && tab === 'desk',
    retry: false,
    refetchInterval: 15000,
    gcTime: 0,
  });
  useEffect(() => {
    const tunnel = connection;
    if (!tunnel) return;
    let previous = connected;
    function update() {
      const ready = tunnel?.state.status === 'connected';
      if (ready === previous) return;
      verifyAfter.current = Date.now();
      previous = ready;
      connect(ready);
      // The enabled edge schedules a single generation check for the visible tabs.
    }
    update();
    return tunnel.watch(update);
  }, [tab, connected]);
  const target = tab === 'codex' ? 'codex' : 'assistant',
    query = target === 'codex' ? c : a,
    v = query.data;
  const edition=a.data?.edition;
  const access=!!c.data?.projectAccess;
  const workspace=target==='codex' && scope!=='consult';
  const profile = tab === 'assistant' && !expanded && !keyboard && !short && search === null;
  const art = useAssets(
    a.data?.assets,
    theme.motion === 'still',
    live && !mutex.current.size && !read(base+target+'/pending') && !outbox(base+target+'/outbox').some(x=>x.state==='local'),
    profile && visible && !mutex.current.size && !a.data?.runs.some((r) => !r.task && active(r)),
  );
  const landing=profile && art.transit && !away && !read(base+target+'/pending')
    && !outbox(base+target+'/outbox').length && !a.data?.runs.some(r=>!r.task && active(r));
  function latestChat(){
    bottom.current=true;
    save(position,'');
    setAway(false);
    expand(true);
    requestAnimationFrame(()=>{
      const el=scroller.current;
      if(el) el.scrollTop=el.scrollHeight;
    });
  }
  const name = a.data?.label || WEB_BUILD.appName || '助手',
    title = target === 'codex' ? 'Codex' : name;
  const running = a.data?.runs || [],
    waiting = a.data?.waiting || [],
    ask = waiting.find((x) => x.id === selected) ?? (!selected ? waiting[0] : undefined);
  const detail = (source === 'assistant' ? a : c).data?.runs.find((r) => r.id === selected);
  const messages = v?.runs.filter((r) => Boolean(r.task)===workspace).sort((x, y) => x.created - y.created) ?? [];
  const latest = messages.at(-1);
  const isBusy = target === 'codex' && !!v?.runs.some((r) => active(r) || r.state === 'stopping');
  const stale = (q: typeof a) =>
    !online || !connected || q.isError || !visible || !q.data || clock - q.dataUpdatedAt >= 30000;
  const key = (t: CompanionTarget, intent: string) =>
    scopeKey(host, t, (t === 'codex' ? c : a).data?.generation ?? 'unknown', intent);
  const draft = key(target, workspace ? 'copy.'+scope : 'message'),
    text = read(draft);
  const answerKey = key('assistant', 'answer.' + ask?.id + '.' + running.find((x) => x.id === ask?.id)?.version);
  const stuck = (t: CompanionTarget) => read(base + t + '/pending');
  const pending = mutex.current.has(target);
  const available = (t: CompanionTarget) => {
    const q = t === 'codex' ? c : a;
    return canWrite(q.dataUpdatedAt, Date.now(), stale(q), mutex.current.has(t) || !!stuck(t));
  };
  const edit = (k: string, value: string) => {
    save(k, value);
    render((n) => n + 1);
  };
  const mailKey = (t: CompanionTarget) => base + t + '/outbox';
  const box = mailKey(target);
  const letters = workspace ? [] : outbox(box).filter((x) => x.generation!==v?.generation||x.thread!==v?.threadId||!messages.some((m) => m.id === x.id));
  const first = letters.find((x) => x.state !== 'accepted');
  function updateMail(k: string, id: string, state?: Letter['state']) {
    const rows = outbox(k);
    if (!rows.some((x) => x.id === id)) return;
    edit(
      k,
      JSON.stringify(state ? rows.map((x) => (x.id === id ? { ...x, state } : x)) : rows.filter((x) => x.id !== id)),
    );
  }
  function enqueue() {
    if(composing.current)return;
    const value = read(draft);
    if (!value.trim()) return;
    const rows = outbox(box);
    if(workspace){
      if (!access||!available('codex')||isBusy||rows.length) return tell('请先核对连接和待发咨询，项目草稿已保留');
      if (value.length>3900) return tell('项目请求最多 3900 字，请拆分发送');
      void send('codex',value,draft);
      return;
    }
    if (target === 'assistant' && value.length > 3000) return tell('单条消息最多 3000 字，请拆分发送');
    if (rows.length >= 40) return tell('待处理消息已满，输入已保留，请先核对回执');
    const next: Letter = {
      id: requestUuid(),
      text: value,
      at:Date.now(),
      generation: v?.generation,
      thread: v?.threadId,
      state: 'local',
    };
    bottom.current = true;
    setAway(false);
    if (landing) latestChat();
    save(box, JSON.stringify([...rows, next]));
    edit(draft, '');
  }
  useLayoutEffect(() => {
    const el = inputBox.current;
    if (!el) return;
    const prior=el.scrollTop;
    // Keep the caret visible after a paste or selection edit. Do not force a
    // middle-of-message edit back to the last line on every keystroke.
    el.style.height = '22px';
    el.style.height = Math.min(88, Math.max(22, el.scrollHeight)) + 'px';
    el.scrollTop = el.selectionEnd === el.value.length ? el.scrollHeight : prior;
  }, [text, tab, keyboard, search,short,tight]);
  const position = key(target, workspace ? 'copy.scroll' : 'scroll');
  useEffect(() => {
    if (tab==='device') return;
    if (!v||workspace) return;
    const provisional = scopeKey(host, target, 'unknown', 'message');
    if (read(provisional) && !read(draft)) {
      save(draft, read(provisional));
      edit(provisional, '');
    }
  }, [draft, v?.generation,tab]);
  function go(t: Tab) {
    setScope('consult');
    save(base + 'tab', t);
    if (location.search) history.replaceState(history.state, '', location.pathname);
    setEntry('index');
    pick(t);
    expand(false);
    find(null);
    show(null);
    tell('');
    bottom.current = true;
    finger.current = null;
    setAway(false);
  }
  function inspect(id: string, t: CompanionTarget = 'assistant') {
    setSource(t);
    select(id);
    show('run');
  }
  function style(patch: Partial<Theme>) {
    const value = { ...theme, ...patch };
    setTheme(value);
    save('console.style', JSON.stringify(value), true);
  }
  useEffect(() => {
    const el = root.current!,
      viewport = window.visualViewport;
    let frame = 0, settled = 0, finalFrame = 0;
    const heights = new Map<boolean, number>();
    const settle = () => {
      cancelAnimationFrame(frame);
      clearTimeout(settled);
      frame = requestAnimationFrame(resize);
      // Safari can publish the final candidate-bar geometry after focusout.
      settled = window.setTimeout(resize, 350);
      clearTimeout(finalFrame);
      finalFrame = window.setTimeout(resize, 720);
    };
    const html = document.documentElement,
      body = document.body;
    const before = [html.style.backgroundColor, body.style.backgroundColor] as const;
    html.style.backgroundColor = body.style.backgroundColor = '#100e1e';
    el.addEventListener('focusin', settle);
    el.addEventListener('focusout', settle);
    // Use one document coordinate space. A fixed layer is composited separately
    // on iOS. Adding offsetTop to that layer can move the whole page twice.
    function pageOrigin() {
      const y=viewport?.pageTop;
      if (typeof y==='number' && Number.isFinite(y)) return Math.max(0,Math.round(y));
      return Math.max(0,Math.round(window.scrollY + (viewport?.offsetTop || 0)));
    }
    function align() {
      if(viewport && Math.abs(viewport.scale-1)>0.01)return;
      const top=el.dataset.raised==='yes'||el.contains(document.activeElement) ? pageOrigin() : 0;
      const value=top+'px';
      if(el.style.top!==value)el.style.top=value;
    }
    function resize() {
      if (viewport && Math.abs(viewport.scale-1)>0.01) return;
      const height = Math.floor(viewport?.height ?? innerHeight);
      if(height<1 || innerHeight<1)return;
      const editing=!!document.activeElement?.matches('textarea, input:not([type=checkbox]), [contenteditable=true]');
      // Some standalone webviews resize both viewports. In that case the
      // usual visual/layout ratio stays at 1 with the keyboard fully open.
      const landscape=matchMedia('(orientation: landscape)').matches;
      if(!editing)heights.set(landscape,innerHeight);
      const base=Math.max(innerHeight,heights.get(landscape)??0);
      const offset = Math.max(0, Math.round(viewport?.offsetTop || 0));
      const typing = height < innerHeight * 0.78 ||
        (editing && (base-height>60 || height<=480 || offset>40 || Math.abs(window.scrollY)>40));
      el.dataset.raised = typing ? 'yes' : 'no';
      const top = typing || editing ? pageOrigin() : 0;
      if(bottom.current)pinUntil.current=performance.now()+450;
      const rows=Math.max(2,Math.min(5,Math.floor((height*0.31)/22)));
      el.style.setProperty('--input-limit', (rows-1)*22+'px');
      const input=inputBox.current;
      if(input && input.selectionEnd===input.value.length)input.scrollTop=input.scrollHeight;
      setTight(typing && height<=358);
      el.style.setProperty('--visible-height', height + 'px');
      el.style.setProperty('--covered-bottom', Math.max(0, innerHeight - top - height) + 'px');
      const value = top + 'px';
      if(el.style.top!==value)el.style.top=value;
      setShort(height <= 480);
      shrink(typing);
    }
    // Some iOS standalone builds publish geometry after resize and keyboard animation.
    let geometry=0;
    function reconcile() {
      if(document.hidden||!el.contains(document.activeElement))return;
      const h=Math.round(viewport?.height??innerHeight);
      if(Math.abs(h-parseFloat(el.style.getPropertyValue('--visible-height')))>1) resize();
      else align();
    }
    function startCheck(){ clearInterval(geometry); geometry=window.setInterval(reconcile,210); }
    function stopCheck(){ clearInterval(geometry); }
    el.addEventListener('focusin',startCheck);
    el.addEventListener('focusout',stopCheck);
    const changed = () => {
      verifyAfter.current = Date.now();
      if(!document.hidden)settle();
      see(!document.hidden);
      tick(Date.now());
      // Re-enable only the visible query. Do not wake the other session.
    };
    resize();
    window.addEventListener('pageshow', settle);
    window.addEventListener('orientationchange', settle);
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', align, {passive:true});
    el.addEventListener('compositionend', settle);
    el.addEventListener('input', align);
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    document.addEventListener('visibilitychange', changed);
    const timer = setInterval(() => tick(Date.now()), 2500);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settled);
      clearTimeout(finalFrame);
      window.removeEventListener('scroll', align);
      el.removeEventListener('compositionend', settle);
      el.removeEventListener('input', align);
      window.removeEventListener('pageshow', settle);
      window.removeEventListener('orientationchange', settle);
      el.removeEventListener('focusin', settle);
      el.removeEventListener('focusout', settle);
      [html.style.backgroundColor, body.style.backgroundColor] = before;
      clearInterval(timer);
      stopCheck();
      el.removeEventListener('focusin',startCheck);
      el.removeEventListener('focusout',stopCheck);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', changed);
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
    };
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && v && search === null) {
      const old = read(position);
      el.scrollTop = old ? Math.max(0, Number(old) || 0) : el.scrollHeight;
      bottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 3;
      setAway(!bottom.current);
    }
  }, [position, tab, search === null]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || search !== null) return;
    const follow = () => {
      if (bottom.current && !finger.current) el.scrollTop = el.scrollHeight;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [letters.at(-1)?.id, letters.length, latest?.id, latest?.version, latest?.response, position, tab, search]);
  useEffect(() => {
    for (const t of ['assistant', 'codex'] as const) {
      const id = stuck(t),
        data = (t === 'codex' ? c : a).data;
      const k = mailKey(t),
        rows = outbox(k);
      if (data && rows.length) {
        const keep = rows.filter((x) => x.thread!==data.threadId||x.generation!==data.generation||!data.runs.some((r) => r.id === x.id));
        if (keep.length !== rows.length) edit(k, JSON.stringify(keep));
      }
      const receipt =
        data && !rows.some(x=>x.id===id && (x.thread!==data.threadId||x.generation!==data.generation)) ? reconcileDraft(id, data.runs, rows.some((x) => x.id === id) ? null : key(t, 'message'), base + 'task') : undefined;
      const action = id && !rows.some(x=>x.id===id) && data?.confirmedActions?.includes(id);
      if (action || receipt) {
        save(base + t + '/pending', '');
        if (
          t === target &&
          ((action && (sheet === 'wait' || sheet === 'cancel' || sheet === 'pending')) ||
            (receipt?.unchanged && (sheet === 'pending' || (receipt.task && sheet === 'task'))))
        )
          show(null);
        if (t === target) tell(action ? '操作已确认' : receipt?.task ? '已确认委派' : '已确认送达');
        render((n) => n + 1);
      }
    }
  }, [a.data, c.data]);
  // Only previously unattempted chat messages are eligible. Never replay an uncertain write.
  useEffect(() => {
    if (
      (tab !== 'assistant' && tab !== 'codex') ||
      !first ||
      first.state !== 'local' ||
      expired(first,Date.now()) ||
      !v ||
      !available(target) ||
      isBusy ||
      !visible ||
      document.hidden ||
      !navigator.onLine ||
      query.isFetching ||
      query.dataUpdatedAt < verifyAfter.current ||
      first.generation !== v.generation ||
      first.thread !== v.threadId
    )
      return;
    if (outbox(box).some((x) => x.id === first.id && x.state === 'local'))
      void send(target, first.text, '', undefined, undefined, false, first.id);
  });
  async function send(
    t: CompanionTarget,
    input: string,
    field: string,
    task?: CompanionMessage['task'],
    item?: CompanionRun,
    cancel = false,
    letterId?: string,
  ) {
    const q = t === 'codex' ? c : a,
      data = q.data;
    if (!data || !available(t) || (!input.trim() && !cancel) || (t === 'codex' && isBusy && !item)) return;
    const requestId = letterId ?? requestUuid(),
      k = base + t + '/pending';
    const project:CompanionMessage['project']=t==='codex' && workspace && !letterId && !item
      ? (/^(状态|项目状态|查看改动)[？?。]?$/.test(input.trim())?'status':scope) : undefined;
    const common = { target: t, requestId, generation: data.generation, threadId: data.threadId };
    const body: CompanionMessage | CompanionAction = item
      ? {
          ...common,
          version: item.version,
          targetId: item.id,
          ...(cancel ? { kind: 'cancel' } : { kind: 'answer', answer: input }),
        }
      : { ...common, text: input, ...(project?{project}:{}), ...(task ? { task } : {}) };
    mutex.current.add(t);
    render((n) => n + 1);
    save(k, requestId);
    if (letterId) updateMail(mailKey(t), letterId, 'checking');
    tell('');
    try {
      const start=performance.now();
      const receipt = await service.send(body);
      if (receipt.requestId !== requestId||receipt.messageId!==(item?.id??requestId)) throw Error();
      linkMetrics.sample('receipt',performance.now()-start);
      if (read(k) !== requestId) return;
      if (letterId) updateMail(mailKey(t), letterId, 'accepted');
      save(k, '');
      if (field && read(field) === input) edit(field, '');
      if (!letterId) show(null);
      if (!task && !item && target === t) {
        bottom.current = true;
        save(position, '');
        setAway(false);
      }
      if (item || task) tell(stage(receipt.state) + ' · ' + (t === 'assistant' ? name : 'Codex'));
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (read(k) !== requestId) return;
      if (status && [400, 401, 403, 409, 429].includes(status) && !(letterId && status === 409)) {
        if (letterId) updateMail(mailKey(t), letterId, 'rejected');
        save(k, '');
        tell('状态已变化，请核对后再操作');
      } else if (read(k) === requestId) tell('未收到回执，已停止发送');
    } finally {
      mutex.current.delete(t);
      render((n) => n + 1);
      // A paused offline query must not keep the submit lock indefinitely.
      void q.refetch();
    }
  }
  const inline = tab === 'assistant' || tab === 'codex';
  const match = messages.filter((r) =>
    (r.title + ' ' + r.response).toLowerCase().includes(search?.trim().toLowerCase() || ''),
  );
  const nav = [
    { id: 'assistant', text: name, i: MoonStar },
    { id: 'codex', text: 'Codex', i: CodeXml },
    { id: 'desk', text: '协作', i: Users },
    { id: 'device', text: '星刊', i: BookOpen },
  ] as const;
  const stopped = stale(query);
  const current = running.find((r) => r.id === ask?.id);
  const tabTitle = nav.find((t) => t.id === tab)!.text;
  const diagnosticFields=[
    ['连接状态',stale(a)?'助手连接未确认':'助手可达'],
    ['接口版本','API '+API_VERSION],
    ['快照时间',a.dataUpdatedAt?time(a.dataUpdatedAt):'未同步'],
  ] as const;
  const diag='请只分析以下状态，给我排查建议。'+diagnosticFields.filter(([key])=>diagnostics.includes(key)).map(([,value])=>value).join(' / ');
  return (
    <div
      ref={root}
      className={
        'mb-console ' +
        theme.colour +
        ' ' +
        theme.density +
        (keyboard ? ' keyboard' : '') +
        (tight ? ' tight' : '') +
        (theme.motion === 'still' ? ' still' : '')
      }
    >
      <div
        className={'mb-frame'+(art.transit?' polar':'')+(landing?' in-orbit':'')+(art.folio?' folio':'')} data-edition={art.transit?undefined:edition?.style}
        onTouchStart={(e) => {
          pinUntil.current=0;
          const el = e.target as Element;
          const point = e.touches[0];
          finger.current =
            point &&
            e.touches.length === 1 &&
            el.closest('.hero, .thread, .line') &&
            !el.closest('button, input, textarea, video[controls]')
              ? { y: point.clientY, x: point.clientX, hero: !!el.closest('.hero') }
              : null;
        }}
        onTouchCancel={() => {
          finger.current = null;
        }}
        onTouchEnd={(e) => {
          const start = finger.current,
            end = e.changedTouches[0];
          finger.current = null;
          if (!start || !end || tab !== 'assistant' || keyboard || search !== null) return;
          const dy = end.clientY - start.y,
            dx = end.clientX - start.x;
          if (Math.abs(dy) < 42 || Math.abs(dy) < Math.abs(dx) * 1.5) return;
          // Let native scroll keep its velocity. Only the portrait or its handle changes layout.
          if (dy < 0 && (start.hero || (e.target as Element).closest('.line'))) expand(true);
          if (dy > 0 && (e.target as Element).closest('.line')) expand(false);
        }}
      >
        {edition&&!art.transit&&<Edition {...edition}/>}
        <header>
          <MoonStar />
          <strong>{tabTitle}</strong>
          <small>{tab === 'assistant' ? art.folio?'日 行':art.transit?'极 光':'星 蚀' : tab === 'codex' ? workspace?'项目副本':'独立咨询' : tab === 'device' ? '今日与手记' : '工作台'}</small>
          <button onClick={() => void query.refetch()} aria-label="刷新连接">
            <i className={stopped ? '' : 'up'} />
            {stopped
              ? v
                ? '上次 ' + time(v.observedAt)
                : query.isPending
                  ? '连接中'
                  : '暂时离线'
              : target === 'assistant'
                ? '与 Mac 同步'
                : workspace ? scope==='edit'?'隔离编辑':'只读检查' : '只读咨询'}
          </button>
          <button className="settings" aria-label="设置" onClick={() => show('appearance')}>
            {art.icon ? <img src={art.icon} alt="" /> : <SlidersHorizontal />}
          </button>
        </header>
        {inline ? (
          <>
            <div className={'hero ' + (profile ? '' : 'closed')} aria-hidden={!profile} inert={!profile}>
              <Art art={art} showing={profile && visible} open={() => show('brief')} />
              <div className="greet">
                <small>{art.folio?'D A Y T R I P':landing?'A U R O R A':'E C L I P S E'}</small>
                <h1>{greeting()}{landing?'。':''}</h1>
                <span>
                  {new Date(clock).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })}
                </span>
              </div>
            </div>
            {tab === 'assistant' && waiting.length > 0 && (
              <button
                className="attention"
                onClick={() => {
                  select('');
                  show('wait');
                }}
              >
                <Bell />
                <b>
                  {waiting.length} 件{stopped ? '待核对' : '等你处理'}
                </b>
                <span>{waiting.map((w) => w.title).join(' · ')}</span>
                <ChevronRight />
              </button>
            )}
            {landing&&<Orbit folio={art.folio} page={orbitPage} select={setOrbitPage} runs={running}
              loading={book.isFetching} failed={book.isError} notes={book.data?.entries}
              open={id=>{go('device');setEntry(id)}} inspect={id=>inspect(id)}
              retry={()=>{if(live&&a.data)void book.refetch()}}
              chat={latestChat} search={()=>{expand(true);find('')}} task={()=>show('task')} compose={()=>show('note')}/>}
            <div className="line">
              {search !== null ? (
                <>
                  <input
                    aria-label="查找消息"
                    placeholder="搜索当前话题"
                    autoFocus
                    enterKeyHint="search"
                    value={search}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && !e.nativeEvent.isComposing) find(null);
                    }}
                    onChange={(e) => find(e.target.value)}
                  />
                  <button aria-label="关闭搜索" onClick={() => find(null)}>
                    <X />
                  </button>
                </>
              ) : (
                <>
                  {tab === 'codex' && (access||workspace) ?
                    <button onClick={()=>show('workspace')} aria-label="切换 Codex 范围">
                    {workspace ? scope==='edit'?'修改副本':'查看副本':'切换到项目'}<ChevronDown /></button>
                  : tab === 'codex' || short || keyboard ? (
                    <span>{tab === 'codex' ? 'Mac 会话 · 仅咨询，无工具' : '当前对话'}</span>
                  ) : (
                    <button aria-expanded={expanded} onClick={() => {if(art.transit&&expanded)setAway(false);expand(!expanded)}}>
                      {expanded ? <ChevronDown /> : <MessageCircleMore />}
                      {expanded ? art.folio?'回到站台':art.transit?'回到星图':'收起对话' : '展开对话'}
                    </button>
                  )}
                  {away && (
                    <button
                      className="jump"
                      onClick={() => {
                        bottom.current = true;
                        save(position, '');
                        setAway(false);
                        const el = scroller.current;
                        if (el) el.scrollTop = el.scrollHeight;
                      }}
                    >
                      回到最新
                      <ChevronDown />
                    </button>
                  )}
                  {keyboard && <button type="button" aria-label="收起键盘" onClick={()=>inputBox.current?.blur()}><KeyboardOff /></button>}
                  <button aria-label="搜索对话" onClick={() => find('')}>
                    <Search />
                  </button>
                </>
              )}
            </div>
            <div
              className="scroll thread"
              ref={scroller}
              onWheel={()=>{pinUntil.current=0}}
              onScroll={(e) => {
                if (search !== null) return;
                const el = e.currentTarget;
                if(bottom.current && !finger.current && performance.now()<pinUntil.current) {
                  el.scrollTop=el.scrollHeight;
                  return;
                }
                bottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 3;
                setAway(!bottom.current);
                save(position, bottom.current ? '' : String(Math.max(0, el.scrollTop)));
              }}
            >
              {search !== null ? (
                match.map((r) => (
                  <button
                    className="row"
                    key={r.id}
                    onClick={() => {
                      bottom.current = false;
                      expand(true);
                      find(null);
                      requestAnimationFrame(() => {
                        bottom.current = false;
                        document.getElementById('msg-' + r.id)?.scrollIntoView({ block: 'start' });
                      });
                    }}
                  >
                    {r.title.slice(0, 64)}
                    <ChevronRight />
                  </button>
                ))
              ) : messages.length || letters.length ? (
                messages.map((r) => (
                  <article key={r.id} id={'msg-' + r.id}>
                    <div className="mine">{r.title}</div>
                    {active(r) && <small>Mac 已收到 · {stage(r.state)}</small>}
                    <div className="answer">
                      <b>✦</b>
                      <span>
                        {r.response ? workspace ? r.response : r.response.split(/(\*\*[^*\n]{1,240}\*\*|`[^`\n]{1,240}`)/g).map((s,i)=>
                          i%2===0?s:s.startsWith('**')?<strong key={i}>{s.slice(2,-2)}</strong>:<code key={i}>{s.slice(1,-1)}</code>) :
                          (active(r) ? (
                            <span className="thinking" role="status" aria-label="正在回复">
                              •••
                            </span>
                          ) : r.state === 'done' ? (
                            '没有收到回复内容，请核对这轮对话。'
                          ) : (
                            stage(r.state)
                          ))}
                      </span>
                    </div>
                    {target==='assistant'&&/^(我把这趟旅行放进星刊了|我在星刊里给你开了一页手记)/.test(r.response??'')&&
                      <button className="row" onClick={()=>{go('device');setEntry(r.id);}}><BookOpen/>展开手记<ChevronRight/></button>}
                    {active(r) && <button onClick={() => inspect(r.id, target)}>{stage(r.state)} · 查看</button>}
                  </article>
                ))
              ) : (
                <div className="answer welcome">
                  <b>✦</b>
                  <span>
                    {stopped
                      ? query.isError && connected
                        ? title + ' 暂时不可用，轻点上方重试'
                        : '等待连接恢复'
                      : tab === 'codex'
                        ? workspace?'输入「状态」核对副本，或告诉我想看哪段代码。':'想一起推敲哪个问题？'
                        : '我在呢。今天过得怎么样？'}
                  </span>
                </div>
              )}
              {search === null &&
                letters.map((x) => {
                  const mismatch = v && (x.generation !== v.generation || x.thread !== v.threadId);
                  const label =
                    x.state === 'accepted'
                      ? 'Mac 已收到 · 等待同步'
                      : x.state === 'checking'
                        ? pending
                          ? '等待 Mac 回执'
                          : '回执未知 · 不会自动重发'
                        : x.state === 'rejected'
                          ? '未接受 · 请核对'
                          : mismatch
                            ? '会话未确认 · 请手动取回'
                            : expired(x,clock)
                              ? '已过发送时限 · 请取回编辑'
                            : stopped
                              ? '仅存本机当前窗口 · 关闭可能丢失'
                              : first?.id !== x.id
                                ? '本机排队 · 等待上一条'
                                : isBusy
                                  ? '等待 Codex 空闲'
                                  : '待发送';
                  return (
                    <article className="outgoing" key={x.id}>
                      <div className="mine">{x.text}</div>
                      <small role="status">{label}</small>
                      {(x.state === 'local' || x.state === 'rejected') && (
                        <button
                          onClick={() => {
                            const saved = outbox(box).find((m) => m.id === x.id);
                            if (!saved || saved.state !== x.state) return;
                            if (read(draft)) return tell('请先处理输入框中的草稿');
                            edit(draft, x.text);
                            updateMail(box, x.id);
                          }}
                        >
                          取回编辑
                        </button>
                      )}
                    </article>
                  );
                })}
            </div>
            {!landing && !keyboard && search === null && tab === 'assistant' && (
              <div className="quick">
                <button onClick={() => show('brief')}>
                  <History />
                  今日简报
                </button>
                <button onClick={() => show('note')}>
                  <PenLine />
                  记一笔
                </button>
                <button onClick={() => show('task')}>
                  <Sparkles />
                  交给 {name}
                </button>
              </div>
            )}
            {stuck(target) && !pending && (
              <button className="alert" onClick={() => show('pending')}>
                核对上次请求 ↗
              </button>
            )}
            {notice && !sheet && <button onClick={() => tell('')}>{notice}</button>}
            <form
              className="compose"
              hidden={search !== null}
              onSubmit={(e) => {
                e.preventDefault();
                enqueue();
              }}
            >
              <label className="composer-field">
              <textarea
                ref={inputBox}
                onFocus={()=>{if(landing)latestChat()}}
                onCompositionStart={()=>{composing.current=true}}
                onCompositionEnd={()=>{composing.current=false}}
                onBlur={()=>{composing.current=false}}
                autoCapitalize="sentences"
                enterKeyHint="enter"
                rows={1}
                maxLength={4000}
                aria-label={'发给 ' + title}
                placeholder={workspace ? scope==='edit'?'只改独立副本…':'想检查哪段代码…' : '和 ' + title + ' 说点什么…'}
                value={text}
                onChange={(e) => edit(draft, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              </label>
              <button
                onPointerDown={e=>{if(document.activeElement===inputBox.current&&!composing.current)e.preventDefault()}}
                disabled={!text.trim()} aria-label={'发送给 ' + title}>
                <SendHorizontal />
              </button>
            </form>
          </>
        ) : (
          <div className="scroll panels" key={tab+entry}>
            {tab === 'device' ? (
              <>
                <Journal edition={book.data} busy={book.isFetching} note={entry} local={notes}
                  open={setEntry} reload={()=>{if(live && a.data)void book.refetch();}}
                  compose={prefix=>{
                    const draftKey=key('assistant','message');
                    if(!read(draftKey)&&!read(scopeKey(host,'assistant','unknown','message')))save(draftKey,prefix);
                    go('assistant');
                  }}/>
              </>
            ) : (
              <>
                <h2>一起推进</h2>
                <button className="row" onClick={() => show('task')}>
                  委派新任务 <Sparkles />
                </button>
                {running
                  .filter((r) => r.task)
                  .map((r) => (
                    <button className="row" key={r.id} onClick={() => inspect(r.id)}>
                      {r.title.slice(0, 50)} <small>{stage(r.state)}</small>
                    </button>
                  ))}
                {desk.isError && <button onClick={() => void desk.refetch()}>项目暂时离线 · 重查</button>}
                {live && !desk.isError && clock-desk.dataUpdatedAt<30000 && desk.data && (
                  <>
                    <p>Mac 授权的项目 · 只读诊断 · 不调用模型</p>
                    {!desk.data.projects.length && <p>暂无可读项目，独立咨询仍可使用。</p>}
                    <select aria-label="当前项目" value={project} onChange={(e) => {
                      filterProject(e.target.value);save(base+'project',e.target.value);
                    }}>
                      <option value="">全部项目 · {desk.data.projects.length}</option>
                      {desk.data.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                    {project && desk.data.projects.some(p=>p.id===project) && <details>
                      <summary>项目状态</summary>
                      <p>{[...desk.data.issues,...desk.data.coordinators].filter(i=>i.projectId===project).reduce((n,i)=>n+i.attention,0)} 件待确认 · 仅汇总已授权记录</p>
                    </details>}
                    {(['issues', 'coordinators'] as const).map((group) => {
                      const items = desk.data[group]
                        .filter((i) => !project || i.projectId === project)
                        .sort((x, y) => y.attention - x.attention || y.updatedAt.localeCompare(x.updatedAt));
                      return (
                        <section key={group}>
                          <h3>
                            {group === 'issues' ? 'Issue' : 'Coordinator'} · {items.length}
                          </h3>
                          {items.map((i) => (
                            <details key={i.id}>
                              <summary>
                                {i.title}
                                <small>
                                  {desk.data.projects.find((p) => p.id === i.projectId)?.title} · {stage(i.state)}{' '}
                                  {i.attention > 0 ? ' · ' + i.attention + ' 件待处理' : ''}
                                </small>
                              </summary>
                              <p>{new Date(i.updatedAt).toLocaleString('zh-CN')}</p>
                              {i.recap && <p>{i.recap}</p>}
                              <button
                                onClick={() => {
                                  const old = read(base + 'task');
                                  edit(
                                    base + 'task',
                                    old + (old ? '\n' : '') + '关于 ' + i.title + '，请帮我梳理下一步。',
                                  );
                                  show('task');
                                }}
                              >
                                起草跟进
                              </button>
                            </details>
                          ))}
                        </section>
                      );
                    })}
                  </>
                )}
                <button className="row" onClick={() => show('note')}>
                  手记 · 当前标签页 <PenLine />
                </button>
                <p>{notes}</p>
              </>
            )}
          </div>
        )}
        {!keyboard && (
          <nav aria-label="工作台">
            {nav.map((t) => (
              <button aria-current={tab === t.id ? 'page' : undefined} key={t.id} onClick={() => go(t.id)}>
                <t.i />
                {t.text}
              </button>
            ))}
          </nav>
        )}
        {sheet && (
          <dialog
            ref={modal}
            onCancel={() => show(null)}
            aria-label="操作详情"
            className="panel"
            onKeyDown={(e) => {
              if (e.key === 'Escape') show(null);
            }}
          >
            <button className="close" aria-label="关闭" onClick={() => show(null)}>
              <X />
            </button>
            {sheet === 'inventory' && <>
                <h2>我的 Mac</h2>
                  {([a,c] as const).map((q,i)=>(
                      <section key={i}>
                        <h3>
                          {i ? 'Codex' : '本地模型'} · {stale(q) ? '连接待核对' : '已连接'}{' '}
                          {q.data && time(q.data.observedAt)}
                        </h3>
                        <p>{i===1?'Mac 启动会话 · 云端推理 · 当前无项目工具':'Mac 宿主 · 助手会话'} · {stale(q)?'待同步':(q.data?.runs.length??0)+' 条近期记录'}</p>
                        {!i&&!q.data?.models.some(m=>m.source==='local')&&<p>{stale(q)?'等待 Mac 返回模型目录':'暂未发现本机模型'}</p>}
                          {q.data?.models.filter(m=>i||m.source==='local').map((m) => (
                            <details key={m.source + m.id}>
                              <summary>
                                {m.id}
                                <small>
                                  {m.source === 'local' ? '本地' : '云端'} ·{' '}
                                  {stale(q)||m.availability !== 'available' ? '可用性未知' : '目录可见'} ·{' '}
                                  {stale(q) ? '活跃情况未知' : m.calls.filter((x) => !x.ended).length + ' 个活跃调用'}
                                </small>
                              </summary>
                              <p>{m.source==='cloud'?'远端服务':stale(q)||m.resident==null?'驻留状态未知':m.resident?'本机已驻留':'本机未驻留'}</p>
                              {m.efforts?.length ? <p>{m.efforts.join(' / ')}</p>:null}
                              {!m.calls.length&&<p>{stale(q)?'调用记录待核对':'当前记录中没有调用'}</p>}
                              {m.calls
                                .slice()
                                .reverse()
                                .map((call) => (
                                  <div key={call.id}>
                                    {!call.ended && stale(q) ? '待核对' : stage(call.state)} ·{' '}
                                    {Math.max(
                                      0,
                                      Math.floor(
                                        ((call.ended || (stale(q) ? q.data!.observedAt : clock)) - call.started) / 1000,
                                      ),
                                    )}
                                    s · {call.id.slice(0, 7)}
                                    {call.runIds.length
                                      ? call.runIds.map((id) => {
                                          const r = q.data!.runs.find((x) => x.id === id);
                                          return r ? (
                                            <button
                                              className="row"
                                              key={id}
                                              onClick={() => inspect(id, q.data!.target)}
                                            >
                                              {r.title.slice(0, 50)}
                                              <ChevronRight />
                                            </button>
                                          ) : (
                                            <span key={id}>历史任务</span>
                                          );
                                        })
                                      : '未归属'}
                                  </div>
                                ))}
                            </details>
                          ))}
                      </section>
                    ),
                )}
                <button
                  className="row"
                  onClick={() => {
                    select('');
                    setDiagnostics([]);
                    show('diagnostic');
                  }}
                >
                  交给 Codex 排查 <ChevronRight />
                </button>
                <button className="row" onClick={() => show('appearance')}>
                  返回设置 <SlidersHorizontal />
                </button>
                <details><summary>连接记录 · 仅此页面</summary>
                  <p>页面版本 · {WEB_BUILD.build}</p>
                  {linkMetrics.report().slice(-3).reverse().map(h=><p key={h.hour}>
                    {time(h.hour*3600000)} · 首次回执 {h.receipt.p50??'—'} ms · 恢复 {h.recovery.p50??'—'} ms
                    <br/>{Object.entries(h.counts).map(([event,n])=>event+' × '+n).join(' · ')}
                  </p>)}
                </details>
                <button onClick={() => show('disconnect')}>断开这台设备</button>
              </>}
            {sheet === 'brief' && (
              <>
                <h2>今日简报</h2>
                <p>{a.data ? '上次同步 ' + time(a.data.observedAt) : '尚未同步'}</p>
                {running
                  .filter((r) => active(r) || new Date(r.created).toDateString() === new Date().toDateString())
                  .reverse()
                  .map((r) => (
                    <button className="row" key={r.id} onClick={() => inspect(r.id)}>
                      {r.title.slice(0, 50)}
                      <small>{stage(r.state)}</small>
                    </button>
                  ))}
              </>
            )}
            {sheet === 'note' && (
              <>
                <h2>记一笔</h2>
                <p>只留在当前标签页</p>
                <textarea
                  aria-label="手记"
                  value={read(base + 'note')}
                  onChange={(e) => edit(base + 'note', e.target.value)}
                  maxLength={3000}
                />
                <button
                  className="primary"
                  disabled={!read(base + 'note').trim()}
                  onClick={() => {
                    const s = (read(base + 'note') + '\n' + notes).slice(0, 16000);
                    save(base + 'notes', s);
                    list(s);
                    edit(base + 'note', '');
                    show(null);
                  }}
                >
                  保存手记
                </button>
              </>
            )}
            {sheet === 'task' && (
              <>
                <h2>交给 {name}</h2>
                <p>在 Mac 后台执行 · 仅提交下方文字</p>
                <select aria-label="任务类型" value={kind} onChange={(e) => taskKind(e.target.value as typeof kind)}>
                  <option value="draft">拟定方案</option>
                  <option value="review">检查内容</option>
                  <option value="inquiry">公开资料检索（可能联网）</option>
                </select>
                <textarea
                  aria-label="任务范围"
                  maxLength={4000}
                  value={read(base + 'task')}
                  onChange={(e) => edit(base + 'task', e.target.value)}
                />
                <button
                  disabled={!available('assistant') || !read(base + 'task').trim()}
                  className="primary"
                  onClick={() => void send('assistant', read(base + 'task'), base + 'task', kind)}
                >
                  确认委派给 {name}
                </button>
              </>
            )}
            {sheet === 'wait' && (
              <>
                <h2>等你决定</h2>
                {waiting.length > 1 &&
                  waiting.map((w) => (
                    <button className="row" key={w.id} onClick={() => select(w.id)}>
                      {w.title}
                      <ChevronRight />
                    </button>
                  ))}
                {ask && current ? (
                  <>
                    <p>原文 · {current.title}</p>
                    <h3>{ask.title}</h3>
                    {ask.options.map((o) => (
                      <button key={o} onClick={() => edit(answerKey, o)}>
                        {o}
                      </button>
                    ))}
                    <textarea
                      aria-label="我的答复"
                      maxLength={600}
                      value={read(answerKey)}
                      onChange={(e) => edit(answerKey, e.target.value)}
                    />
                    <button
                      className="primary"
                      disabled={!available('assistant') || !read(answerKey).trim()}
                      onClick={() => void send('assistant', read(answerKey), answerKey, undefined, current)}
                    >
                      确认答复
                    </button>
                  </>
                ) : (
                  <p>{stale(a) ? '等待同步' : '这件事的状态已更新'}</p>
                )}
              </>
            )}
            {(sheet === 'run' || sheet === 'cancel') && detail && (
              <>
                <h2>{sheet === 'cancel' ? '停止这项工作？' : stage(detail.state)}</h2>
                <p>{detail.title}</p>
                <p>{detail.response}</p>
                {detail.state === 'awaiting' && <button onClick={() => show('wait')}>查看追问</button>}
                {active(detail) && (
                  <button
                    disabled={!available(source)}
                    onClick={() =>
                      sheet === 'run' ? show('cancel') : void send(source, '', '', undefined, detail, true)
                    }
                  >
                    {sheet === 'run' ? '停止这项工作' : '确认停止 · 尚未完成的部分将中断'}
                  </button>
                )}
              </>
            )}
            {sheet === 'workspace' && <>
              <h2>这次让 Codex 做什么？</h2>
              <p>项目范围仅限 Mac 为这部手机准备的 {name} 源码副本。相关代码片段会发给 Codex。改动留在副本，合入前由你确认。</p>
              {(['consult','review','edit'] as const).map((s,i)=>
                <button key={s} className="row" disabled={pending||(s!=='consult'&&!access)}
                  onClick={()=>{setScope(s);find(null);show(null);tell('');bottom.current=true;setAway(false)}}>
                  {['独立咨询','查看副本','修改副本'][i]}<ChevronRight/>
                </button>)}
              {workspace&&access&&<button className="primary" disabled={isBusy||!available('codex')} onClick={()=>void send('codex','状态','')}>查看改动</button>}
            </>}
            {sheet === 'diagnostic' && (
              <>
                <h2>排查预览</h2>
                {diagnosticFields.map(([label])=><label key={label} className="row">
                  <input type="checkbox" checked={diagnostics.includes(label)} onChange={e=>setDiagnostics(e.target.checked?[...diagnostics,label]:diagnostics.filter(x=>x!==label))}/>
                  {label}
                </label>)}
                <p>{diagnostics.length?diag:'只将勾选的状态放入草稿。'}</p>
                {read(key('codex', 'message')) && <p>请先处理 Codex 里的草稿，原文已保留。</p>}
                <button
                  disabled={
                    !diagnostics.length || stale(c) || !c.data || !!read(key('codex', 'message')) || !!read(scopeKey(host, 'codex', 'unknown', 'message'))
                  }
                  className="primary"
                  onClick={() => {
                    if (!diagnostics.length||stale(c)||read(key('codex', 'message'))) return;
                    edit(key('codex', 'message'), diag);
                    go('codex');
                  }}
                >
                  放入 Codex 草稿
                </button>
              </>
            )}
            {sheet === 'pending' && (
              <>
                <h2>等待核对</h2>
                <p>请求 {stuck(target)} 未确认。请先核对 Mac 上的记录，再解除发送限制。</p>
                <p>按原编号核对。未确认的文本仅在当前窗口暂存，关闭后可能丢失。</p>
                <button onClick={() => void query.refetch()}>刷新回执</button>
                <button
                  onClick={() => {
                    updateMail(box, stuck(target));
                    edit(base + target + '/pending', '');
                    show(null);
                  }}
                >
                  已人工核对
                </button>
              </>
            )}
            {sheet === 'disconnect' && (
              <>
                <h2>解除配对</h2>
                <p>此窗口的草稿和随手记将清除。星刊手记保留在 Mac，重新配对后不能沿用旧配对的手记。Mac 上的任务继续执行。</p>
                <button onClick={() => void disconnectHere()}>确认断开</button>
              </>
            )}
            {sheet === 'appearance' && (
              <>
                <h2>设置</h2>
                <button className="row" onClick={()=>show('inventory')}>模型与连接 <ChevronRight/></button>
                <h3>外观预览</h3>
                <p>仅此设备</p>
                <div className="swatches" role="group" aria-label="配色">
                  {(['iris', 'rose', 'jade'] as const).map((x, i) => (
                    <button key={x} aria-pressed={theme.colour === x} onClick={() => style({ colour: x })}>
                      <span className={x} />
                      {['星紫', '暮玫', '墨玉'][i]}
                    </button>
                  ))}
                </div>
                <button
                  className="row"
                  onClick={() => style({ density: theme.density === 'airy' ? 'compact' : 'airy' })}
                >
                  间距 · {theme.density === 'airy' ? '舒展' : '紧凑'} <ChevronRight />
                </button>
                <button className="row" onClick={() => style({ motion: theme.motion === 'still' ? 'auto' : 'still' })}>
                  动效 · {theme.motion === 'still' ? '静止' : '跟随系统'} <ChevronRight />
                </button>
                <button onClick={() => style(settings(''))}>恢复默认</button>
              </>
            )}
            {notice && <p role="status">{notice}</p>}
          </dialog>
        )}
      </div>
    </div>
  );
}
