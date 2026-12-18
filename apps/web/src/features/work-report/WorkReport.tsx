import {
  Fragment,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { card, drips, strip, wide, wordmarkSvg } from './draw.ts';
import { buildModel, HOUR, MINUTE, type Model, packed, type ReportInput, type Segment } from './model.ts';
import { clock, commitNotice, eventLine, momentText, multiDay, sharedText, spanText, stamp, taskTitle, who } from './say.ts';
import { dayName, dur, HEAD, hours, sp, STATUS } from './text.ts';
import './work-report.css';

// The report itself: the chart first, the replay behind it (plan「外层：统计图」「里层：回放」). It takes
// data only, no API client, route or login, so the exported page can carry it (h).

export type ReportMode = 'cover' | 'replay';

/** Where the user's own version can lead back to the records; the public one has no links. */
export interface ReportLinks {
  task?: (n: number) => string;
  question?: (n: number) => string;
}

export interface WorkReportProps extends ReportInput {
  links?: ReportLinks;
  /** Asks for the commits again, after they could not be read. */
  onRetryCommits?: () => void;
  /** Where it opens: the chart, or the replay at a time (ms). */
  start?: { mode: ReportMode; at?: number };
  onModeChange?: (mode: ReportMode) => void;
  /** Buttons at the right of the head, in the user's own version (准备公开). */
  actions?: ReactNode;
}

const SPEEDS = [5, 10, 30, 60];
const NEAR = 1200;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const Icon = {
  play: (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
  ),
  pause: (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" />
    </svg>
  ),
  prev: (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3 3h2v10H3zM13 3v10L6 8z" fill="currentColor" />
    </svg>
  ),
  next: (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M11 3h2v10h-2zM3 3v10l7-5z" fill="currentColor" />
    </svg>
  ),
};

function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth((w) => (Math.abs(el.clientWidth - w) > 1 ? el.clientWidth : w)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** An SVG whose content is markup drawn by draw.ts. React leaves it alone while the markup is the same. */
function Svg({
  className,
  width,
  height,
  html,
  style,
}: {
  className?: string;
  width?: number;
  height?: number;
  html: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      className={className}
      width={width}
      height={height}
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function WorkReport(props: WorkReportProps) {
  const { report, commits, pub, timeZone } = props;
  const M = useMemo(() => buildModel({ report, commits, pub, timeZone }), [report, commits, pub, timeZone]);
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  const [mode, setMode] = useState<ReportMode>(props.start?.mode ?? 'cover');
  const [t, setT] = useState(props.start?.at ?? M.end);
  const small = width > 0 && width < 620;
  const mid = !small && width < 980;
  const onModeChange = props.onModeChange;
  const go = useCallback(
    (next: ReportMode, at?: number) => {
      const swap = () => {
        flushSync(() => {
          setMode(next);
          if (at !== undefined) setT(at);
        });
        onModeChange?.(next);
      };
      if (!document.startViewTransition || calm()) swap();
      else document.startViewTransition(swap);
    },
    [onModeChange],
  );
  return (
    <div ref={root} className={`wr${small ? ' small' : ''}${mid ? ' mid' : ''}${pub ? ' pub' : ''}`}>
      {width > 0 && <Head M={M} mode={mode} actions={pub ? null : props.actions} />}
      {width === 0 ? null : mode === 'cover' ? (
        <Cover M={M} small={small} onGo={(at) => go('replay', at)} onRetry={props.onRetryCommits} />
      ) : (
        <Replay
          M={M}
          small={small}
          t={t}
          setT={setT}
          onCover={() => go('cover')}
          links={pub ? {} : (props.links ?? {})}
          onRetry={props.onRetryCommits}
        />
      )}
    </div>
  );
}

/**
 * The page head. On the chart only 「工作报告」: the chart has the title and the dates, and the public
 * version shows no head there at all. In the replay the wordmark, the title and the name with the dates.
 */
function Head({ M, mode, actions }: { M: Model; mode: ReportMode; actions?: ReactNode }) {
  const cover = mode === 'cover';
  if (M.pub && cover) return null;
  const mark = wordmarkSvg();
  return (
    <header className="page-head">
      <div className="grow">
        {!cover && (
          <div className="brand">
            <svg viewBox={mark.viewBox} style={{ height: mark.height }} role="img" aria-label="Vibench" dangerouslySetInnerHTML={{ __html: mark.inner }} />
          </div>
        )}
        <h1>{cover ? '工作报告' : HEAD}</h1>
        {!cover && (
          <p>
            「{M.title}」，{spanText(M)}
            {M.over || M.pub ? '' : '，还在进行'}
          </p>
        )}
      </div>
      {actions}
    </header>
  );
}

// ---- The chart

/** The chart alone, as it is exported: the wide one or the tall one. */
export function WorkReportCard({ model, tall }: { model: Model; tall: boolean }) {
  const c = useMemo(() => card(model, tall), [model, tall]);
  return <div className="wr-card" dangerouslySetInnerHTML={{ __html: c.svg }} />;
}

function Cover({
  M,
  small,
  onGo,
  onRetry,
}: {
  M: Model;
  small: boolean;
  onGo: (at: number) => void;
  onRetry?: () => void;
}) {
  const c = useMemo(() => card(M, small), [M, small]);
  const img = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState<{ left: number; text: string } | null>(null);
  const when = (clientX: number) => {
    const r = img.current!.getBoundingClientRect();
    const f = (((clientX - r.left) / r.width) * c.w - c.from) / (c.to - c.from);
    return M.begin + clamp(f, 0, 1) * (M.end - M.begin);
  };
  const days = M.dayNo(M.end) + 1;
  const notice = commitNotice(M);
  return (
    <div className="cover">
      <div className="cover-img" ref={img} role="img" aria-label={c.say} onClick={() => onGo(M.end)}>
        <div dangerouslySetInnerHTML={{ __html: c.still }} />
        <div
          ref={line}
          className="cover-line"
          style={{ top: `${(c.y0 / c.h) * 100}%`, height: `${((c.y1 - c.y0) / c.h) * 100}%` }}
          onPointerMove={(e) => {
            const r = line.current!.getBoundingClientRect();
            const at = when(e.clientX);
            const left = ((c.from + ((at - M.begin) / (M.end - M.begin)) * (c.to - c.from)) / c.w) * r.width;
            setHead({ left, text: `从 ${clock(M, at)} 看起` });
          }}
          onPointerLeave={() => setHead(null)}
          onClick={(e) => {
            e.stopPropagation();
            onGo(when(e.clientX));
          }}
        >
          <div style={{ height: '100%' }} dangerouslySetInnerHTML={{ __html: c.line }} />
          {head && (
            <i className="cover-head" style={{ left: head.left }}>
              <b>{head.text}</b>
            </i>
          )}
        </div>
      </div>
      <div className="cover-foot">
        <button type="button" className="btn main go" onClick={() => onGo(M.end)}>
          {Icon.play}看这{days === 1 ? '一天' : ` ${days} 天`}是怎么过的
        </button>
        <span>点时间线上的任意一刻，就从那里看起</span>
      </div>
      {notice && (
        <p className="cover-note" role="status">
          {M.commitState === 'loading' ? '提交还在读，读到后补进图里。' : `提交${notice}。图上先不画提交。`}
          {M.commitState === 'unavailable' && onRetry && (
            <>
              {' '}
              <button type="button" className="ref" onClick={onRetry}>
                再读一次
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}

// ---- The replay

interface ReplayProps {
  M: Model;
  small: boolean;
  t: number;
  setT: (t: number) => void;
  onCover: () => void;
  links: ReportLinks;
  onRetry?: () => void;
}

function Replay({ M, small, t, setT, onCover, links, onRetry }: ReplayProps) {
  const W = M.W;
  const root = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLElement>(null);
  const stripWidth = useWidth(stripRef);
  const S = useMemo(() => (stripWidth ? strip(M, stripWidth, small) : null), [M, stripWidth, small]);
  const [playing, setPlaying] = useState(false);
  const [skip, setSkip] = useState<Model['gaps'][number] | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const [all, setAll] = useState(false);
  const [rest, setRest] = useState(false);
  const [speed, setSpeed] = useState(() => {
    const active = (M.end - M.begin - M.gaps.reduce((x, g) => x + g.b - g.a, 0)) / MINUTE;
    return SPEEDS.reduce((x, s) => (Math.abs(active / s - 45) < Math.abs(active / x - 45) ? s : x));
  });
  const tRef = useRef(t);
  tRef.current = t;
  const hotRef = useRef(hot);
  hotRef.current = hot;
  const scrollTo = useRef<number | null>(null);

  const seek = useCallback((at: number) => setT(clamp(at, M.begin, M.end)), [M, setT]);
  const pause = () => {
    setPlaying(false);
    setSkip(null);
  };
  const play = () => {
    if (tRef.current >= M.end - NEAR) {
      setHot(null);
      tRef.current = M.begin;
      seek(M.begin);
    }
    setPlaying(true);
  };
  const step = (dir: 'prev' | 'next') => {
    pause();
    setHot(null);
    const stops = M.replay.stops;
    seek(
      dir === 'next'
        ? (stops.find((x) => x > t + NEAR / 2) ?? M.end)
        : (stops.findLast((x) => x < t - NEAR / 2) ?? M.begin),
    );
  };
  const jump = (i: number) => {
    pause();
    const m = M.moments[i]!;
    seek(m.at);
    if (m.kind === 'mostVersions') {
      const n = M.arts.findLast((a) => a.n === m.artifact)?.tasks[0];
      if (n !== undefined) {
        setOpen((s) => new Set(s).add(n));
        scrollTo.current = n;
      }
    }
    setHot(i);
  };

  // Playing: a frame at a time, the gaps where nobody works crossed in about two seconds and said so.
  useEffect(() => {
    if (!playing) return;
    const gapAt = (at: number) => M.gaps.find((g) => at >= g.a && at < g.b - NEAR / 2) ?? null;
    if (calm()) {
      // Reduced motion: no motion, one step a second, a gap in one step.
      const id = setInterval(() => {
        const gap = gapAt(tRef.current);
        const next = Math.min(M.end, gap ? gap.b : tRef.current + speed * MINUTE);
        tRef.current = next;
        setT(next);
        if (next >= M.end) setPlaying(false);
      }, 1000);
      return () => clearInterval(id);
    }
    let then = performance.now(),
      raf = 0,
      until = 0;
    const frame = (now: number) => {
      const dt = Math.min(80, now - then) / 1000;
      then = now;
      const before = tRef.current;
      const gap = gapAt(before);
      setSkip(gap);
      const rate = gap ? Math.max(speed * MINUTE, (gap.b - gap.a) / 1.8) : speed * MINUTE;
      const next = Math.min(M.end, gap ? gap.b : Infinity, before + dt * rate);
      tRef.current = next;
      setT(next);
      const hit = M.moments.findIndex((m) => m.at > before && m.at <= next);
      if (hit >= 0) {
        setHot(hit);
        until = now + 3200;
      } else if (hotRef.current !== null && now > until) {
        const m = M.moments[hotRef.current];
        if (!(m && 'to' in m && m.to > next)) setHot(null);
      }
      if (next >= M.end) {
        setPlaying(false);
        setSkip(null);
      } else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, M, setT]);

  // The deck's height, for what sticks under it.
  useLayoutEffect(() => {
    const deck = deckRef.current,
      el = root.current;
    if (!deck || !el) return;
    const set = () => el.style.setProperty('--deck', `${deck.offsetHeight}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(deck);
    return () => observer.disconnect();
  }, []);

  // The flags of the key moments are in the strip's markup: the one picked is marked there.
  useEffect(() => {
    for (const f of stripRef.current?.querySelectorAll<SVGGElement>('.flag') ?? [])
      f.classList.toggle('on', Number(f.dataset.moment) === hot);
  }, [hot, S]);

  // The time bubble stays inside the strip.
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b || !S) return;
    const x = S.x(t),
      half = b.offsetWidth / 2;
    b.style.transform = `translateX(${Math.min(0, S.width - x - half) + Math.max(0, half - x) - half}px)`;
  });

  useEffect(() => {
    if (scrollTo.current === null) return;
    const row = root.current?.querySelector(`.row[data-task="${scrollTo.current}"]`);
    scrollTo.current = null;
    row?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  });

  const st = useMemo(() => M.replay.at(t), [M, t]);
  const end = t >= M.end;
  const dayIndex = Math.max(
    0,
    M.days.findLastIndex((d) => d.from <= t),
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea')) return;
    const k = (
      { ArrowLeft: 'prev', ArrowRight: 'next', ' ': 'play' } as Record<string, 'prev' | 'next' | 'play' | undefined>
    )[e.key];
    if (!k || (k === 'play' && target.closest('button'))) return;
    e.preventDefault();
    if (k === 'play') {
      if (playing) pause();
      else play();
    } else step(k);
  };

  const drag = useRef(false);
  const seekStrip = (clientX: number) => {
    if (!S) return;
    const r = stripRef.current!.getBoundingClientRect();
    seek(M.begin + (clientX - r.left - S.p) / S.k);
  };

  const hotMoment = hot === null ? null : M.moments[hot];
  const tight = stripWidth > 0 && stripWidth < 1080;
  const working = workingAt(M, st, t);
  const lastEvent = M.events.findLast((e) => e.at <= t + NEAR);
  const x = S ? S.x(t) : 0;

  return (
    <div ref={root} className="replay-root" style={{ display: 'contents' }} onKeyDown={onKeyDown}>
      <div className="deck" ref={deckRef}>
        <div className="tally">
          <span className="g">
            <b>{hours(st.stats.workMinutes)}</b> 小时
            <i>
              {st.stats.workers} 个 {W.worker}
              {tight ? '' : ' 加起来'}
            </i>
          </span>
          <span className="g">
            <b>{st.stats.tasksDone}</b> / {st.stats.tasks}
            <i>个{M.pub ? '任务' : ' Task '}做完了</i>
          </span>
          {M.mine.length > 0 && (
            <span className="g">
              <b>{st.stats.commits}</b> 次提交
              <i>
                {tight
                  ? `${st.stats.codeCommits} 次改代码`
                  : `${st.stats.codeCommits} 次改了代码${st.stats.unknown ? `，另有 ${st.stats.unknown} 次认不出是谁交的` : ''}`}
              </i>
            </span>
          )}
          <span className="g me">
            <b>{st.stats.interventions}</b> 次
            <i>
              {W.me}介入
              {tight ? '' : `，说话 ${st.stats.messages}，回答 ${st.stats.answerSubmissions}`}
            </i>
          </span>
        </div>
        <div
          ref={stripRef}
          className="strip"
          role="slider"
          tabIndex={0}
          aria-label="时间"
          aria-valuemin={Math.floor(M.begin / MINUTE)}
          aria-valuemax={Math.floor(M.end / MINUTE)}
          aria-valuenow={Math.floor(t / MINUTE)}
          aria-valuetext={`${stamp(M, t)}，${working.length} 个 ${W.worker} 在工作`}
          style={
            {
              height: S?.total ?? 140,
              '--zone': `${S?.zone ?? 0}px`,
              '--x': `${x}px`,
              '--cut': `${(S?.width ?? 0) - x}px`,
            } as React.CSSProperties
          }
          onPointerDown={(e) => {
            const flag = (e.target as Element).closest('[data-moment]');
            if (flag) return jump(Number((flag as SVGGElement).dataset.moment));
            setHot(null);
            pause();
            stripRef.current!.setPointerCapture(e.pointerId);
            drag.current = true;
            seekStrip(e.clientX);
          }}
          onPointerMove={(e) => drag.current && seekStrip(e.clientX)}
          onPointerUp={() => (drag.current = false)}
          onPointerCancel={() => (drag.current = false)}
        >
          {S && (
            <>
              {hotMoment && 'to' in hotMoment && (
                <i
                  className="range"
                  style={{ left: S.x(hotMoment.at), width: S.x(hotMoment.to) - S.x(hotMoment.at) }}
                />
              )}
              <Svg className="later" width={S.width} height={S.total} html={S.body} />
              <Svg className="past" width={S.width} height={S.total} html={S.body} />
              <Svg className="over" width={S.width} height={S.total} html={S.over} />
              <i className="head">
                <b ref={bubble}>{skip ? `跳过${sp(skip.b - skip.a)}` : stamp(M, t)}</b>
              </i>
            </>
          )}
        </div>
        <div className="ctl">
          <span className="keys">
            <button
              type="button"
              className="key"
              aria-label="上一件事"
              title="上一件事（←）"
              onClick={() => step('prev')}
            >
              {Icon.prev}
            </button>
            <button type="button" className="key play" onClick={() => (playing ? pause() : play())}>
              {playing ? Icon.pause : Icon.play}
              <span>{playing ? '暂停' : end ? '从头播放' : '播放'}</span>
            </button>
            <button
              type="button"
              className="key"
              aria-label="下一件事"
              title="下一件事（→）"
              onClick={() => step('next')}
            >
              {Icon.next}
            </button>
          </span>
          <button
            type="button"
            className="speed"
            title="换一档速度"
            onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]!)}
          >
            1 秒走 {speed === 60 ? '1 小时' : `${speed} 分钟`}
          </button>
          <p className="cap" aria-live="off">
            {hotMoment ? (
              <>
                <i>{hot! + 1}</i>
                <b>{momentText(M, hotMoment).head}</b>
              </>
            ) : skip ? (
              `停了${sp(skip.b - skip.a)}${skip.waiting ? `，${skip.waiting} 个问题在等${W.me}` : `，没有 ${W.worker} 在工作`}`
            ) : end && !M.over ? (
              `现在${working.length ? `还有 ${working.length} 个 ${W.worker} 在工作` : `没有 ${W.worker} 在工作`}`
            ) : lastEvent ? (
              <>
                <time>{clock(M, lastEvent.at)}</time>
                {eventLine(M, lastEvent)}
              </>
            ) : null}
          </p>
          <button
            type="button"
            className="link"
            onClick={() => {
              pause();
              onCover();
            }}
          >
            回到图
          </button>
        </div>
      </div>
      {M.moments.length > 0 && (
        <section className="moments" aria-label="关键时刻">
          <h2>关键时刻</h2>
          <ol>
            {M.moments.map((m, i) => {
              const text = momentText(M, m);
              return (
                <li key={i}>
                  <button type="button" className={hot === i ? 'on' : undefined} onClick={() => jump(i)}>
                    <i>{i + 1}</i>
                    <span>
                      <time>{stamp(M, m.at)}</time>
                      <b>{text.head}</b>
                      {(text.sub || text.ref) && (
                        <small>
                          {text.ref && <em>{text.ref}</em>} {text.sub}
                        </small>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <div className="board">
        <Now M={M} t={t} st={st} working={working} links={links} onTask={(n) => setOpen((s) => new Set(s).add(n))} />
        <Gantt
          M={M}
          small={small}
          t={t}
          st={st}
          day={dayIndex}
          open={open}
          all={all}
          rest={rest}
          links={links}
          onToggle={(n) =>
            setOpen((s) => {
              const next = new Set(s);
              if (!next.delete(n)) next.add(n);
              return next;
            })
          }
          onAll={() => setAll((v) => !v)}
          onRest={() => setRest((v) => !v)}
          onSeek={(at) => {
            pause();
            seek(at);
          }}
          onDay={(i) => {
            pause();
            setHot(null);
            seek(i === M.days.length - 1 ? M.end : M.days[i]!.to - 1);
          }}
          onRetry={onRetry}
        />
      </div>
    </div>
  );
}

type Snapshot = ReturnType<Model['replay']['at']>;

/** Who is working at `t`, with the span and the Task they work on. */
function workingAt(M: Model, st: Snapshot, t: number) {
  const end = t >= M.end;
  const out: { w: number; a: number; task: number | null }[] = [];
  for (const [name, state] of st.workers) {
    if (state !== 'working') continue;
    const w = M.workers.find((x) => x.name === name);
    if (!w) continue;
    const s = w.spans.findLast((x) => x.a <= t && (x.b > t || (end && x.live)));
    if (!s) continue;
    const task =
      s.tasks[0] ??
      M.tasks.find((x) => x.segments.some((g) => g.w === w.i && g.a <= t && (g.b > t || (end && g.live))))?.n ??
      null;
    out.push({ w: w.i, a: s.a, task });
  }
  return out.sort((p, q) => p.a - q.a);
}

function QuestionRef({ n, links }: { n: number; links: ReportLinks }) {
  return links.question ? (
    <a className="ref" href={links.question(n)}>
      Q{n}
    </a>
  ) : (
    <span className="ref-text">Q{n}</span>
  );
}

function Now({
  M,
  t,
  st,
  working,
  links,
  onTask,
}: {
  M: Model;
  t: number;
  st: Snapshot;
  working: ReturnType<typeof workingAt>;
  links: ReportLinks;
  onTask: (n: number) => void;
}) {
  const W = M.W;
  const end = t >= M.end;
  const groups = new Map<number, { n: number; waited: number }[]>();
  for (const [n, waited] of st.waiting) {
    const q = M.qs.find((x) => x.n === n);
    const g = q?.group ?? -n;
    groups.set(g, [...(groups.get(g) ?? []), { n, waited }]);
  }
  const idle = [...st.workers.values()].filter((s) => s === 'idle').length;
  const recent = M.events
    .filter((e) => e.at <= t + NEAR)
    .slice(-3)
    .reverse();
  return (
    <section className="now" aria-label="这一刻">
      <h2>
        {end && !M.over ? '现在' : '这一刻'}
        <time>{stamp(M, t)}</time>
      </h2>
      {groups.size > 0 && (
        <div className="wait">
          <h3>
            {st.waiting.size} 个问题在等{W.me}
          </h3>
          <ul>
            {[...groups.values()].map((qs) => (
              <li key={qs[0]!.n}>
                <span>
                  {M.pub
                    ? `${qs.length} 个问题`
                    : qs.map((q, i) => (
                        <Fragment key={q.n}>
                          {i > 0 && ' '}
                          <QuestionRef n={q.n} links={links} />
                        </Fragment>
                      ))}
                </span>
                <small>等了{sp(Math.max(...qs.map((q) => q.waited)))}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="busy">
        <h3>{working.length ? `${working.length} 个 ${W.worker} 在工作` : `没有 ${W.worker} 在工作`}</h3>
        <ul>
          {working.map(({ w, a, task }) => (
            <li
              key={w}
              className={task !== null ? 'task' : undefined}
              onClick={task !== null ? () => onTask(task) : undefined}
            >
              <span>{task !== null ? taskTitle(M, task) : who(M, w)}</span>
              <small>
                {task !== null ? `${who(M, w)}，` : `没有归到${M.pub ? '任务' : ' Task'}，`}已{sp(t - a)}
              </small>
            </li>
          ))}
        </ul>
        {idle > 0 && <p>另外 {idle} 个开着，没在工作</p>}
      </div>
      <div className="just">
        <h3>刚发生</h3>
        <ul>
          {recent.map((e, i) => (
            <li key={`${e.at}-${i}`}>
              <time>{clock(M, e.at)}</time>
              <span>{eventLine(M, e)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ---- One day, a Task a row

interface DayLane {
  from: number;
  to: number;
  width: number;
  x: (at: number) => number;
}

function laneOf(M: Model, day: Model['days'][number], width: number): DayLane {
  const half = 30 * MINUTE;
  const from = Math.floor(M.local(day.from) / half) * half - M.off;
  const to = Math.ceil(M.local(day.to) / half) * half - M.off;
  return { from, to, width, x: (at) => ((clamp(at, from, to) - from) / (to - from)) * width };
}

function Lane({ M, L, h, marks }: { M: Model; L: DayLane; h: number; marks: string }) {
  const grid = useMemo(() => {
    const every = (L.width / ((L.to - L.from) / MINUTE)) * 60 >= 20 ? 60 : 180;
    const lines: string[] = [];
    for (let m = Math.ceil(M.local(L.from) / MINUTE / every) * every; m * MINUTE - M.off <= L.to; m += every)
      lines.push(`M${L.x(m * MINUTE - M.off).toFixed(1)} 0V${h}`);
    const quiet = M.gaps
      .filter((g) => g.long && g.a < L.to && g.b > L.from)
      .map(
        (g) =>
          `<rect class="quiet" x="${L.x(g.a).toFixed(1)}" width="${(L.x(g.b) - L.x(g.a)).toFixed(1)}" height="${h}"/>`,
      )
      .join('');
    return `${quiet}<path d="${lines.join('')}"/>`;
  }, [M, L, h]);
  return (
    <span className="lane" style={{ height: h }}>
      <Svg className="grid" width={L.width} height={h} html={grid} />
      <Svg className="later" width={L.width} height={h} html={marks} />
      <Svg className="past" width={L.width} height={h} html={marks} />
    </span>
  );
}

/** Bars in a row. Two that touch lose the end of the first to show a gap; a start never moves. */
function bars(L: DayLane, spans: { a: number; b: number }[], y: number, h: number) {
  const list = spans
    .filter((s) => s.b > L.from && s.a < L.to)
    .sort((p, q) => p.a - q.a)
    .map((s) => ({ a: L.x(s.a), b: Math.max(L.x(s.b), L.x(s.a) + 3) }));
  list.forEach((s, i) => {
    const n = list[i + 1];
    if (n && n.a - s.b < 1.5) s.b = Math.max(s.a + 2, n.a - 1.5);
  });
  return list
    .map(
      (s) =>
        `<rect class="b" x="${s.a.toFixed(1)}" y="${y}" width="${Math.max(2, s.b - s.a).toFixed(1)}" height="${h}" rx="${Math.min(2.5, (s.b - s.a) / 2).toFixed(1)}"/>`,
    )
    .join('');
}

function pile(L: DayLane, spans: { a: number; b: number }[], h: number) {
  const { lanes, count } = packed(spans);
  const n = Math.max(count, 3),
    step = h / n;
  return Array.from({ length: n }, (_, i) =>
    bars(
      L,
      lanes.filter((s) => s.lane === i),
      5 + h - step * (i + 1),
      Math.max(2, step - 1.5),
    ),
  ).join('');
}

interface GanttProps {
  M: Model;
  small: boolean;
  t: number;
  st: Snapshot;
  day: number;
  open: ReadonlySet<number>;
  all: boolean;
  rest: boolean;
  links: ReportLinks;
  onToggle: (n: number) => void;
  onAll: () => void;
  onRest: () => void;
  onSeek: (at: number) => void;
  onDay: (i: number) => void;
  onRetry?: () => void;
}

function Gantt(props: GanttProps) {
  const { M, small, t, st, day: index, open, all, links } = props;
  const W = M.W;
  const box = useRef<HTMLElement>(null);
  const boxWidth = useWidth(box);
  const day = M.days[index];
  const width = Math.max(200, boxWidth - (small ? 32 : 368));
  const L = useMemo(() => (day ? laneOf(M, day, width) : null), [M, day, width]);
  const end = t >= M.end;
  const taskWord = M.pub ? '任务' : 'Task';
  const many = multiDay(M);

  const rows = day ? day.tasks : [];
  const folded = !!day?.other;
  const shown = rows.filter((r) => !folded || all || day!.visible.has(r.n) || open.has(r.n));
  const hidden = rows.filter((r) => !shown.includes(r));
  const you = day
    ? M.you.filter((y) => y.at >= day.from && y.at < (index === M.days.length - 1 ? day.to + 1 : day.to))
    : [];
  const dragging = useRef(false);
  const axisRef = useRef<HTMLSpanElement>(null);
  const seekAxis = (clientX: number) => {
    if (!L) return;
    const r = axisRef.current!.getBoundingClientRect();
    props.onSeek(Math.min(L.to - 600, L.from + ((clientX - r.left) / r.width) * (L.to - L.from)));
  };
  const dx = L ? L.x(t) : 0;

  return (
    <section
      ref={box}
      className="gantt"
      aria-label="每件事的经过"
      style={{ '--x': `${dx}px`, '--cut': `${(L?.width ?? 0) - dx}px` } as React.CSSProperties}
    >
      {many && (
        <nav className="days" aria-label="按天看">
          {M.days.map((d, i) => (
            <button
              type="button"
              key={d.from}
              className={i === index ? 'on' : undefined}
              aria-current={i === index ? 'date' : undefined}
              onClick={() => props.onDay(i)}
            >
              <b>{dayName(M.local(d.from))}</b>
              <span>
                {d.workers} 个 {W.worker} 工作 {d.workMs < HOUR ? dur(d.workMs) : `${hours(d.workMs / MINUTE)} 小时`}
              </span>
              <span>
                {d.tasksDone
                  ? `做完 ${d.tasksDone} 个${M.pub ? '任务' : ' Task'}`
                  : `还没有做完的${M.pub ? '任务' : ' Task'}`}
                {d.commits ? `，${d.commits} 次提交` : ''}
              </span>
            </button>
          ))}
        </nav>
      )}
      <div className="gantt-head">
        <h2>{many && day ? dayName(M.local(day.from)) : '每件事的经过'}</h2>
        <p className="legend">
          <span>
            <i className="k work" />
            在工作
          </span>
          <span>
            <i className="k life" />
            {taskWord} 还没完
          </span>
          <span>
            <i className="k say" />
            {W.me}说话
          </span>
          <span>
            <i className="k ans" />
            {W.me}回答
          </span>
          <span>
            <i className="k wait" />
            有问题在等{W.me}
          </span>
          {M.mine.length > 0 && (
            <>
              <span>
                <i className="k cell" />
                改代码的提交
              </span>
              <span>
                <i className="k cell d" />
                只改文档的提交
              </span>
            </>
          )}
          {M.unknown > 0 && (
            <span>
              <i className="k cell q" />
              认不出是谁交的提交
            </span>
          )}
        </p>
      </div>
      {L && day && boxWidth > 0 && (
        <>
          <div className="axis">
            <span />
            <span
              ref={axisRef}
              className="lane"
              style={{ height: 38 }}
              onPointerDown={(e) => {
                axisRef.current!.setPointerCapture(e.pointerId);
                dragging.current = true;
                seekAxis(e.clientX);
              }}
              onPointerMove={(e) => dragging.current && seekAxis(e.clientX)}
              onPointerUp={() => (dragging.current = false)}
              onPointerCancel={() => (dragging.current = false)}
            >
              <Svg width={L.width} height={38} html={axisMarks(M, L)} />
            </span>
            <span />
          </div>
          <div className="row you">
            <span className="name">
              <b>{W.me}</b>
              <small>
                说话 {you.filter((y) => y.kind === 'message').length} 次，回答{' '}
                {you.filter((y) => y.kind === 'answer').length} 次
              </small>
            </span>
            <Lane M={M} L={L} h={44} marks={youMarks(M, L, you)} />
            <span className="st" />
          </div>
          <CommitRow M={M} L={L} onRetry={props.onRetry} />
          {shown.map((r) => {
            const task = M.task.get(r.n)!;
            const status = st.tasks.get(r.n) ?? null;
            const on = task.segments.some((g) => g.a <= t && (g.b > t || (end && g.live)));
            return (
              <TaskRow
                key={r.n}
                M={M}
                L={L}
                n={r.n}
                status={status}
                on={on}
                cross={[r.continued ? '前一天开始' : '', r.continues ? '第二天继续' : ''].filter(Boolean).join('，')}
                open={open.has(r.n)}
                onToggle={props.onToggle}
                story={open.has(r.n) ? <Story M={M} L={L} n={r.n} t={t} links={links} onSeek={props.onSeek} /> : null}
              />
            );
          })}
          {day.loose.length > 0 && (
            <div className="row loose">
              <span className="name">
                <b>
                  {rows.length
                    ? `没有归到${M.pub ? '任务' : ' Task '}的工作`
                    : `这一天的工作还没有分${M.pub ? '任务' : ' Task'}`}
                </b>
                <small>
                  {new Set(day.loose.map((s) => s.w)).size} 个 {W.worker}，
                  {dur(day.loose.reduce((x, s) => x + s.b - s.a, 0))}
                </small>
              </span>
              <Lane M={M} L={L} h={44} marks={pile(L, day.loose, 34)} />
              <span className="st" />
            </div>
          )}
          {hidden.length > 0 && (
            <button type="button" className="row more" onClick={props.onAll}>
              <span className="name">
                <b>
                  另外 {hidden.length} 个{M.pub ? '任务' : ' Task'}
                </b>
                <small>合计 {dur(hidden.reduce((x, r) => x + r.workMs, 0))}，点开列出来</small>
              </span>
              <Lane M={M} L={L} h={56} marks={pile(L, day.other ?? [], 46)} />
              <span className="st chev">展开</span>
            </button>
          )}
          {folded && all && (
            <button type="button" className="row more" onClick={props.onAll}>
              <span className="name">
                <b>只看最久的 12 个</b>
              </span>
              <span />
              <span className="st chev">收起</span>
            </button>
          )}
          <RestTasks M={M} day={day} open={props.rest} onToggle={props.onRest} />
          {!M.pub && M.elsewhere > 0 && (
            <p className="aside">同一段时间，仓库里还有别的会话交的 {M.elsewhere} 次提交，不算在这份报告里。</p>
          )}
        </>
      )}
    </section>
  );
}

function axisMarks(M: Model, L: DayLane) {
  const minutes = (L.to - L.from) / MINUTE;
  const every = [60, 120, 180, 240, 360].find((e) => (L.width / minutes) * e >= 64) ?? 360;
  const out: string[] = [];
  for (let m = Math.ceil(M.local(L.from) / MINUTE / every) * every; m * MINUTE - M.off <= L.to; m += every) {
    const at = m * MINUTE - M.off;
    const x = L.x(at);
    const text = at === L.to && m % 1440 === 0 ? '24:00' : clock(M, at);
    out.push(
      `<text x="${clamp(x, 0, L.width - 1)}" y="14" text-anchor="${x < 14 ? 'start' : x > L.width - 14 ? 'end' : 'middle'}">${text}</text>`,
    );
  }
  const gaps = M.gaps
    .filter((g) => g.long && g.a < L.to && g.b > L.from)
    .map((g) => {
      const a = L.x(g.a),
        b = L.x(g.b),
        l = `停了${sp(g.b - g.a)}`,
        l2 = `${l}，${g.waiting} 个问题在等${M.W.me}`,
        room = b - a - 6;
      const s = g.waiting && room >= wide(l2, 12) ? l2 : room >= wide(l, 12) ? l : '';
      return s ? `<text class="gap" x="${(a + b) / 2}" y="32" text-anchor="middle">${s}</text>` : '';
    })
    .join('');
  return out.join('') + gaps;
}

function youMarks(M: Model, L: DayLane, you: Model['you']) {
  const waits = M.waits
    .filter(({ a, b }) => a < L.to && b > L.from)
    .map(
      ({ a, b }) =>
        `<rect class="w" x="${L.x(a).toFixed(1)}" y="31" width="${Math.max(2, L.x(b) - L.x(a)).toFixed(1)}" height="6" rx="1.5"/>`,
    )
    .join('');
  return (
    waits +
    you
      .map((y) =>
        y.kind === 'message'
          ? `<rect class="m" x="${(L.x(y.at) - 1.25).toFixed(1)}" y="7" width="2.5" height="21"/>`
          : `<circle class="m" cx="${L.x(y.at).toFixed(1)}" cy="24" r="3.2"/>`,
      )
      .join('')
  );
}

/** The commits of the day, under 「你」. Without commits (or a git repository) there is no such row. */
function CommitRow({ M, L, onRetry }: { M: Model; L: DayLane; onRetry?: () => void }) {
  const notice = commitNotice(M);
  if (notice)
    return (
      <div className="row commits">
        <span className="name">
          <b>提交</b>
        </span>
        <span className="gone" role="status">
          {notice}
          {M.commitState === 'unavailable' && onRetry && (
            <>
              {' '}
              <button type="button" className="ref" onClick={onRetry}>
                再读一次
              </button>
            </>
          )}
        </span>
        <span className="st" />
      </div>
    );
  if (!M.commits.length) return null;
  const list = M.commits.filter((c) => c.at >= L.from && c.at < L.to);
  const mine = list.filter((c) => c.kind !== 'q').length,
    q = list.length - mine,
    code = list.filter((c) => c.kind === 'c').length;
  const say = q
    ? `${mine ? `${mine} 次，另有 ` : ''}${q} 次认不出是谁交的`
    : mine
      ? `${mine} 次，${code} 次改了代码`
      : '这一天没有';
  return (
    <div className="row commits">
      <span className="name">
        <b>提交</b>
        <small>{say}</small>
      </span>
      <Lane M={M} L={L} h={48} marks={drips(list, { x: L.x, x0: 0, y: 6, h: 38, col: 7, cell: 7, gap: 1 })} />
      <span className="st" />
    </div>
  );
}

const TaskRow = memo(function TaskRow({
  M,
  L,
  n,
  status,
  on,
  cross,
  open,
  onToggle,
  story,
}: {
  M: Model;
  L: DayLane;
  n: number;
  status: string | null;
  on: boolean;
  cross: string;
  open: boolean;
  onToggle: (n: number) => void;
  story: ReactNode;
}) {
  const task = M.task.get(n)!;
  const marks = useMemo(() => {
    const end = task.closedAt ?? M.end;
    const a = L.x(Math.max(task.created, L.from)),
      b = L.x(Math.min(end, L.to));
    const life =
      end > L.from && task.created < L.to ? `<path class="life" d="M${a.toFixed(1)} 18H${b.toFixed(1)}"/>` : '';
    const tip =
      task.closedAt !== null && task.closedAt >= L.from && task.closedAt < L.to
        ? task.moves.at(-1)!.s === 'done'
          ? `<path class="done" d="M${(b - 1).toFixed(1)} 18l3 3.5 5.5-7.5"/>`
          : `<path class="done" d="M${b.toFixed(1)} 14l7 8m0-8l-7 8"/>`
        : '';
    return life + bars(L, task.segments, 12, 12) + tip;
  }, [M, L, task]);
  return (
    <>
      <button
        type="button"
        className={`row${open ? ' open' : ''}${on ? ' busy' : ''}${status ? '' : ' ahead'}`}
        data-task={n}
        aria-expanded={open}
        onClick={() => onToggle(n)}
      >
        <span className="name">
          <span className="tt">
            {!M.pub && <em>T{n}</em>} {taskTitle(M, n)}
          </span>
          {cross && <small>{cross}</small>}
        </span>
        <Lane M={M} L={L} h={36} marks={marks} />
        <span className="st">
          {status ? (
            <>
              <i className={`s ${on ? 'on' : status}`} />
              {on ? '在工作' : (STATUS[status] ?? status)}
            </>
          ) : (
            '还没开始'
          )}
        </span>
      </button>
      {story}
    </>
  );
});

function RestTasks({
  M,
  day,
  open,
  onToggle,
}: {
  M: Model;
  day: Model['days'][number];
  open: boolean;
  onToggle: () => void;
}) {
  if (!day.rest.length) return null;
  const last = (n: number) => M.task.get(n)!.moves.at(-1)?.s ?? 'todo';
  const todo = day.rest.filter((n) => last(n) === 'todo').length,
    gone = day.rest.length - todo;
  return (
    <div className="rest">
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <b>
          {[todo ? `还没派出去的 ${todo} 个` : '', gone ? `没派出去就不做了的 ${gone} 个` : '']
            .filter(Boolean)
            .join('，')}
        </b>
        <span>{open ? '收起' : '展开'}</span>
      </button>
      {open && (
        <ul>
          {day.rest.map((n) => (
            <li key={n}>
              <span>
                {!M.pub && <em>T{n}</em>} {taskTitle(M, n)}
              </span>
              <small>
                {clock(M, M.task.get(n)!.created)} 建立，{STATUS[last(n)] ?? last(n)}
              </small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- One Task's course

interface Line {
  at: number;
  to?: number | null;
  work?: boolean;
  text: ReactNode;
  tail?: ReactNode;
  made?: Model['mine'];
}

function Story({
  M,
  L,
  n,
  t,
  links,
  onSeek,
}: {
  M: Model;
  L: DayLane;
  n: number;
  t: number;
  links: ReportLinks;
  onSeek: (at: number) => void;
}) {
  const task = M.task.get(n)!;
  const many = multiDay(M);
  const when = (at: number) => `${many ? `${stamp(M, at)}` : clock(M, at)}`;
  const lines: Line[] = [{ at: task.created, text: '建立' }];
  const order = task.segments;
  const used = new Set<Model['mine'][number]>();
  const near = (at: number, s: Segment, pad: number) => at >= s.a - pad && at <= s.b + pad;
  const artRefs = (list: Model['arts']) =>
    list.map((x, i) => (
      <Fragment key={`${x.n}-${x.version}`}>
        {i > 0 && '、'}
        <span className="ref-text" title={x.title}>
          A{x.n}-{x.version}
        </span>
      </Fragment>
    ));
  order.forEach((s, i) => {
    const arts = task.arts.filter((x) => x.w === s.w && near(x.at, s, 6000));
    const first = order.findIndex((x) => x.w === s.w) === i,
      same = i > 0 && order[i - 1]!.w === s.w;
    const made = M.mine.filter((c) => c.w === s.w && near(c.at, s, NEAR) && c.tasks.includes(n));
    for (const c of made) used.add(c);
    const verb = s.joined ? '加派' : first ? (i ? '交' : '派') : '再次派活';
    lines.push({
      at: s.a,
      to: s.live ? null : s.b,
      work: true,
      text:
        same && !s.joined ? (
          verb
        ) : (
          <>
            {verb}给 <b>{who(M, s.w)}</b>
          </>
        ),
      tail: s.live ? (
        `还在工作，已经${sp(s.b - s.a)}`
      ) : (
        <>
          工作{sp(s.b - s.a)}
          {arts.length > 0 && (M.pub ? `，交出 ${arts.length} 份文件` : <>，交出 {artRefs(arts)}</>)}
          {made.length > 0 && `，${made.length} 次提交`}
        </>
      ),
      made,
    });
  });
  for (const c of M.mine.filter((x) => x.tasks.includes(n) && !used.has(x)))
    lines.push({ at: c.at, text: '1 次提交', made: [c] });
  const inSpan = (x: Model['arts'][number]) => order.some((s) => s.w === x.w && near(x.at, s, 6000));
  for (const x of task.arts.filter((y) => !inSpan(y)))
    lines.push({ at: x.at, text: M.pub ? '交出 1 份文件' : <>交出 {artRefs([x])}</> });
  for (const m of task.moves)
    if (m.s === 'submitted' || m.s === 'done' || m.s === 'dropped')
      lines.push({ at: m.at, text: <b>{STATUS[m.s]}</b> });
  lines.sort((x, y) => x.at - y.at || (x.work ? -1 : 1));

  const versions = task.arts.length,
    files = new Set(task.arts.map((x) => x.n)).size;
  const commits = M.mine.filter((c) => c.tasks.includes(n)).length;
  return (
    <div className="story">
      {task.workers.map((w) => {
        const worker = M.workers[w]!;
        const opens = worker.open
          .map((o) =>
            o.a < L.to && o.b > L.from
              ? `<path class="life" d="M${L.x(o.a).toFixed(1)} 14H${L.x(o.b).toFixed(1)}M${L.x(o.a).toFixed(1)} 9v10${o.live ? '' : `M${L.x(o.b).toFixed(1)} 9v10`}"/>`
              : '',
          )
          .join('');
        return (
          <div key={w} className="row sub">
            <span className="name">
              <span>{who(M, w)}</span>
              {!M.pub && worker.sub && <small>{worker.sub}</small>}
            </span>
            <Lane
              M={M}
              L={L}
              h={28}
              marks={
                opens +
                bars(
                  L,
                  task.segments.filter((s) => s.w === w),
                  9,
                  10,
                )
              }
            />
            <span className="st" />
          </div>
        );
      })}
      <p className="sum">
        一共工作{sp(task.work)}，派活 {order.length} 次{files ? `，交出 ${files} 份文件、${versions} 版` : ''}
        {commits ? `，${commits} 次提交` : ''}。{sharedText(M, task)}
        {!M.pub && links.task && (
          <a className="ref" href={links.task(n)}>
            在 Thread 里看 T{n}
          </a>
        )}
      </p>
      <ol>
        {lines.map((l, i) => (
          <li key={i} className={`${l.work ? 'w' : ''}${l.at > t + NEAR ? ' ahead' : ''}`} onClick={() => onSeek(l.at)}>
            <time>
              {when(l.at)}
              {l.to && l.to - l.at >= MINUTE ? `–${clock(M, l.to)}` : ''}
            </time>
            <span>
              {l.text}
              {l.tail && <small>{l.tail}</small>}
              {!M.pub && <Titles list={l.made} />}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The titles of a span's commits, at most three, only in the user's own version. */
function Titles({ list }: { list?: Model['mine'] }) {
  if (!list?.length) return null;
  const top = list.slice(0, list.length === 4 ? 4 : 3);
  return (
    <ul className="made">
      {top.map((c, i) => (
        <li key={i} className={c.kind}>
          {c.title}
        </li>
      ))}
      {list.length > top.length && <li className="rest">另外 {list.length - top.length} 次</li>}
    </ul>
  );
}
