import { useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Check,
  MessageCircle,
  PenLine,
  Search,
  Sparkle,
} from 'lucide-react';
import type { CompanionRun } from '@vibench/http';

type Page = 'recent' | 'notes';
type Entry = { id: string; title: string; created: number };
type Props = {
  folio?: boolean;
  page: Page;
  select: (p: Page) => void;
  runs: CompanionRun[];
  notes?: Entry[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  open: (id: string) => void;
  inspect: (id: string) => void;
  compose: () => void;
  chat: () => void;
  search: () => void;
  task: () => void;
};
const stamp = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
function row(r: Entry, icon: ReactNode, detail: string, open: () => void, done = false) {
  return (
    <button className={done ? 'orbit-row done' : 'orbit-row'} key={r.id} onClick={open}>
      {icon}
      <span>
        {r.title}
        <small>{detail}</small>
      </span>
      <ChevronRight />
    </button>
  );
}
// Horizontal gestures are scoped to the index. Page scroll and keyboard geometry stay native.
export function Orbit(p: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const [unfolded, unfold] = useState(false);
  const recent = p.page === 'recent';
  const jobs = p.runs.filter((r) => r.task).sort((x, y) => y.created - x.created);
  const latest = p.runs.filter((r) => !r.task).sort((x, y) => y.created - x.created)[0];
  return (
    <section
      className={'orbit-index' + (p.folio && !unfolded ? ' folded' : '')}
      aria-label="切换近况与手记"
      onPointerDownCapture={() => {
        swiped.current = false;
      }}
      onClickCapture={(e) => {
        if (swiped.current && e.detail > 0) {
          e.preventDefault();
          e.stopPropagation();
          swiped.current = false;
        }
      }}
      onTouchStart={(e) => {
        swiped.current = false;
        const t = e.touches[0];
        start.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchCancel={() => {
        start.current = null;
      }}
      onTouchEnd={(e) => {
        const s = start.current,
          t = e.changedTouches[0];
        start.current = null;
        if (!s || !t || e.touches.length) return;
        const dx = t.clientX - s.x;
        if (p.folio && Math.abs(t.clientY-s.y)>45 && Math.abs(dx)<22 && e.currentTarget.scrollTop<=0) {
          swiped.current=true;
          unfold(t.clientY<s.y);
        }
        if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(t.clientY - s.y) * 1.6) {
          swiped.current = true;
          if (p.folio) unfold(true);
          p.select(dx < 0 ? 'notes' : 'recent');
        }
      }}
    >
      {p.folio && <button className="day-pass" aria-expanded={unfolded} onClick={()=>unfold(!unfolded)}>
        <BookOpen/><span>随行手札<small>近况　/　手记</small></span>
        <i aria-hidden="true"/><b>{unfolded?'收起':'翻开'}</b><ChevronRight/>
      </button>}
      <div className="orbit-track" hidden={p.folio && !unfolded}>
        <svg viewBox="0 0 340 50" fill="none" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-8 32 Q85 4 164 25 T349 19" stroke="currentColor" />
          <circle cx="120" cy="17" r="1.6" fill="currentColor" />
          <circle cx="224" cy="35" r="2" fill="currentColor" />
        </svg>
        <button aria-label="切换到近况" aria-pressed={recent} onClick={() => p.select('recent')}>
          <Sparkle />
          近况
        </button>
        <button className="orbit-search" aria-label="查找对话" onClick={p.search}>
          <Search />
        </button>
        <button aria-label="切换到手记" aria-pressed={!recent} onClick={() => p.select('notes')}>
          <Sparkle />
          手记
        </button>
      </div>
      <div key={p.page} className="orbit-list" hidden={p.folio && !unfolded}>
        {recent ? (
          <>
            <button className="orbit-row latest" aria-label="继续对话" onClick={p.chat}>
              <MessageCircle />
              <span>
                {latest?.title || '开始一段对话'}
                <small>{latest ? '继续对话 · ' + stamp(latest.created) : '一起找个有趣的问题'}</small>
              </span>
              <ArrowUpRight />
            </button>
            {jobs
              .slice(0, 5)
              .map((r) =>
                row(
                  r,
                  r.state === 'done' ? <Check /> : <Sparkle />,
                  (r.state === 'awaiting' ? '等你确认' : r.state === 'done' ? '已完成' : '查看任务') +
                    ' · ' +
                    stamp(r.created),
                  () => p.inspect(r.id),
                  r.state === 'done',
                ),
              )}
            <button className="orbit-row" onClick={p.task}>
              <PenLine />
              <span>交给 Zoe 一件事</span>
              <ChevronRight />
            </button>
          </>
        ) : (
          <>
            {p.notes
              ?.slice(0, 6)
              .map((r) =>
                row(r, <BookOpen />, new Date(r.created).toLocaleDateString('zh-CN'), () => p.open(r.id)),
              )}
            {p.loading && !p.notes && <p role="status">正在取回手记…</p>}
            {p.failed && (
              <button className="orbit-row" onClick={p.retry}>
                手记未更新 · 重试
              </button>
            )}
            {!p.failed && !p.loading && !p.notes?.length && <p>在这里收好想留住的片段。</p>}
            <button className="orbit-row" onClick={p.compose}>
              <PenLine />
              <span>记一笔</span>
              <ChevronRight />
            </button>
            <button className="orbit-row" onClick={() => p.open('index')}>
              <BookOpen />
              <span>全部手记与星刊</span>
              <ChevronRight />
            </button>
          </>
        )}
      </div>
    </section>
  );
}
