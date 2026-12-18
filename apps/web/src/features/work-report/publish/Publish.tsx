import type {
  CoordinatorWorkReportLabelsInput,
  CoordinatorWorkReportResponse,
  ReportLabel,
  ReportSubject,
} from '@vibench/http';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { checkReportLabels, editLabel, titleLength, type TitleHit } from '@vibench/work-report/check.ts';
import { type PublicReport, toPublicReport } from '@vibench/work-report/public.ts';
import type { CommitsView } from '../model.ts';
import { HIDDEN_TASK } from '../text.ts';
import { WorkReport, type ReportMode } from '../WorkReport.tsx';
import './publish.css';

/**
 * 准备公开 (kb/plans/2026-12-17-work-report「7. 准备公开」, the design's tab 3): every public title next to its
 * source, in four groups, and the public version drawn from them beside it. Which group a title is in, what
 * the public data holds and whether it can be exported are lib/work-report's (check.ts, public.ts); this only
 * shows them and says what the user did. Data and callbacks only: the page owns the requests.
 */
export interface PublishProps {
  data: CoordinatorWorkReportResponse;
  commits: CommitsView;
  timeZone?: string;
  /** The rewrite was asked for and its answer has not come back yet. */
  starting: boolean;
  onSave: (labels: CoordinatorWorkReportLabelsInput['labels']) => void;
  onRewrite: () => void;
  /** Why the last save or rewrite did not go through. */
  problem?: string | null;
  /** Makes the three files from the public data as shown (export/). Without it the button stays off. */
  onExport?: (pub: PublicReport) => void;
  /** The files are being made. */
  exporting?: boolean;
  /** The files made (export/'s ExportFiles): they take the place of the list until 回去改标题. */
  exported?: ReactNode;
  /**
   * 命令行导出: lets the command line's public version put out these titles, with the text shown. Only the
   * user's click calls it; without it the block is not shown.
   */
  onConfirm?: (labels: { subject: ReportSubject; text: string }[]) => void;
  /** Takes back every confirmation. */
  onRevoke?: () => void;
  /** A confirm or a take-back has not been answered yet. */
  confirming?: boolean;
  back?: ReactNode;
}

type Row = ReturnType<typeof checkReportLabels>['rows'][number];
type Group = 'todo' | 'miss' | 'ok' | 'hid';
const GROUP: Record<Row['state'], Group> = { pending: 'todo', missing: 'miss', ready: 'ok', hidden: 'hid' };
const FOUND: Record<TitleHit['kind'], string> = {
  path: '路径',
  email: '邮箱',
  url: '网址',
  ip: 'IP 地址',
  device: '设备名',
};
const NO_LABELS = new Map<ReportSubject, ReportLabel>();

const isTask = (s: ReportSubject) => s.startsWith('task:');
const prefix = (s: ReportSubject) => (s === 'coordinator' ? '整份报告的标题' : isTask(s) ? `T${s.slice(5)}` : '角色');
const inputName = (row: Row) =>
  row.subject === 'coordinator'
    ? '整份报告的公开标题'
    : isTask(row.subject)
      ? `${prefix(row.subject)} 的公开标题`
      : `角色 ${row.source} 的公开标题`;
/** What the public version shows when a title has none. */
const shownAs = (s: ReportSubject) =>
  s === 'coordinator' ? '显示成「工作报告」' : isTask(s) ? `显示成「${HIDDEN_TASK}」` : '不写角色，只写 Agent';

export function Publish(props: PublishProps) {
  const { data, commits } = props;
  const timeZone = props.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  // What the user just did, until the next read of the labels has it.
  const [local, setLocal] = useState({ of: data, map: NO_LABELS });
  const overrides = local.of === data ? local.map : NO_LABELS;
  // Restored without a text: waits in 「没有改写出来」 for one, nothing saved yet.
  const [revealed, setRevealed] = useState<ReadonlySet<ReportSubject>>(new Set());
  const [drafts, setDrafts] = useState<ReadonlyMap<ReportSubject, string>>(new Map());

  const saved = useMemo(() => {
    const map = new Map(data.labels.map((l) => [l.subject, l]));
    for (const [s, l] of overrides) map.set(s, l);
    for (const s of revealed) {
      const l = map.get(s);
      if (l?.hidden && !l.text) map.set(s, { ...l, hidden: false });
    }
    return map;
  }, [data.labels, overrides, revealed]);
  const rows = useMemo(
    () => checkReportLabels({ report: data.report, labels: [...saved.values()], checkNames: data.checkNames }).rows,
    [data, saved],
  );

  const live = useMemo(() => {
    const map = new Map(saved);
    for (const [s, text] of drafts) {
      const base = map.get(s);
      const source = rows.find((r) => r.subject === s)?.source ?? '';
      map.set(s, base ? editLabel(base, text) : draftLabel(s, source, text));
    }
    return [...map.values()];
  }, [saved, drafts, rows]);
  const check = useMemo(
    () => checkReportLabels({ report: data.report, labels: live, checkNames: data.checkNames }),
    [data, live],
  );

  // The preview follows the typing a moment later, as the design does.
  const [shown, setShown] = useState(live);
  useEffect(() => {
    const timer = setTimeout(() => setShown(live), 200);
    return () => clearTimeout(timer);
  }, [live]);
  const pub = useMemo(
    () => toPublicReport({ ...data, labels: shown }, commits.state === 'ready' ? commits : { state: 'none' }, timeZone),
    [data, shown, commits, timeZone],
  );

  // What is exported: the titles as they stand now (typing is saved on leaving the box, before this click).
  const exportData = () =>
    toPublicReport({ ...data, labels: live }, commits.state === 'ready' ? commits : { state: 'none' }, timeZone);

  const put = (labels: ReportLabel[]) =>
    setLocal((s) => {
      const map = new Map(s.of === data ? s.map : NO_LABELS);
      for (const l of labels) map.set(l.subject, l);
      return { of: data, map };
    });
  const forget = (s: ReportSubject) =>
    setDrafts((d) => {
      if (!d.has(s)) return d;
      const next = new Map(d);
      next.delete(s);
      return next;
    });
  const save = (row: Row, change: Pick<ReportLabel, 'text' | 'hidden' | 'allowed'>) => {
    const base = saved.get(row.subject) ?? draftLabel(row.subject, row.source, '');
    // The Server keeps a confirmation only while the title stays shown with the same text.
    const confirmedText = !change.hidden && change.text === base.text ? base.confirmedText : null;
    put([{ ...base, ...change, confirmedText, check: false, by: 'user' }]);
    props.onSave([{ subject: row.subject, ...change }]);
  };
  const act = {
    type: (row: Row, text: string) => setDrafts((d) => new Map(d).set(row.subject, text)),
    // Enter or leaving the box: what was typed is kept. Emptied, it shows as hidden.
    commit(row: Row) {
      const text = drafts.get(row.subject);
      if (text === undefined) return;
      forget(row.subject);
      const before = saved.get(row.subject);
      if (text === (before?.text ?? '')) return;
      if (text.trim()) save(row, { text, hidden: false, allowed: false });
      else if (before && !before.hidden) save(row, { text: null, hidden: true, allowed: false });
    },
    hide(row: Row) {
      const before = saved.get(row.subject);
      const text = drafts.get(row.subject) ?? before?.text ?? null;
      forget(row.subject);
      save(row, {
        text: text?.trim() ? text : null,
        hidden: true,
        allowed: text === before?.text && !!before?.allowed,
      });
    },
    show(row: Row) {
      const before = saved.get(row.subject);
      if (before?.text) save(row, { text: before.text, hidden: false, allowed: before.allowed });
      else setRevealed((r) => new Set(r).add(row.subject));
    },
    allow(row: Row) {
      const text = drafts.get(row.subject) ?? saved.get(row.subject)?.text ?? null;
      forget(row.subject);
      save(row, { text, hidden: false, allowed: true });
    },
  };

  const [mode, setMode] = useState<ReportMode>('cover');
  const [tab, setTab] = useState<'list' | 'view'>('list');
  const [lit, setLit] = useState<ReportSubject | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const writeFirst = () => listRef.current?.querySelector<HTMLInputElement>('.item.miss input')?.focus();

  const rewrite = data.rewrite;
  const running = props.starting || rewrite?.state === 'running';
  const unlabeled = rows.filter((r) => !r.label).length;
  const hiddenTasks = check.rows.filter(
    (r) => isTask(r.subject) && (r.state === 'hidden' || r.state === 'missing'),
  ).length;

  return (
    <div className="wpub" data-tab={tab}>
      <header className="pub-head">
        <div className="grow">
          <h1>准备公开</h1>
          <p>会写出去的每一句标题都在这里，改一个字预览就跟着变</p>
        </div>
        {props.back}
      </header>
      {running ? (
        <Running data={data} unlabeled={unlabeled} />
      ) : (
        <>
          <div className="pub-tabs" role="tablist" aria-label="看哪一边">
            {(['list', 'view'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {k === 'list' ? '标题' : '预览'}
              </button>
            ))}
          </div>
          <div className="pub-page">
            <section className="pub-list" aria-label="公开标题">
              {props.exported ?? (
                <>
              <div
                ref={listRef}
                className="pub-scroll"
                onPointerOver={(e) =>
                  setLit(
                    (((e.target as HTMLElement).closest('[data-subject]') as HTMLElement | null)?.dataset
                      .subject as ReportSubject) ?? null,
                  )
                }
                onPointerLeave={() => setLit(null)}
              >
                {rewrite && rewrite.state !== 'running' && unlabeled > 0 && (
                  <div className="pub-note" role="status">
                    <b>
                      {rewrite.state === 'failed'
                        ? `标题没有改写成：${rewrite.error ?? '没有说原因'}`
                        : `还有 ${unlabeled} 条没有改写`}
                    </b>
                    <p>可以自己写，也可以让 Agent 再试一次。没有标题的不会写出去。</p>
                    <div className="do">
                      {rewrite.state === 'failed' && (
                        <button type="button" className="btn main" onClick={writeFirst}>
                          自己写标题
                        </button>
                      )}
                      <button type="button" className="btn" onClick={props.onRewrite}>
                        再试一次
                      </button>
                    </div>
                  </div>
                )}
                <Groups rows={rows} drafts={drafts} act={act} unlabeled={unlabeled} onRewrite={props.onRewrite} />
              </div>
              {props.onConfirm && props.onRevoke && (
                <Cli rows={rows} busy={!!props.confirming} onConfirm={props.onConfirm} onRevoke={props.onRevoke} />
              )}
              {commits.state === 'unavailable' && <p className="pub-warn">提交还没读到，导出的图和网页里不会有提交</p>}
              {props.problem && (
                <p className="pub-warn" role="alert">
                  {props.problem}
                </p>
              )}
              <div className="pub-foot">
                <p>
                  {check.pending ? `还有 ${check.pending} 条要你看，看完才能导出` : '都看过了'}
                  {hiddenTasks > 0 && (
                    <small>
                      {hiddenTasks} 条会显示成「{HIDDEN_TASK}」
                    </small>
                  )}
                </p>
                <button
                  type="button"
                  className="btn main"
                  disabled={!check.canExport || !props.onExport || props.exporting || commits.state === 'loading'}
                  onClick={() => props.onExport?.(exportData())}
                >
                  {props.exporting ? '正在生成…' : '导出公开版'}
                </button>
              </div>
                </>
              )}
            </section>
            <section className="pub-view" aria-label="预览">
              <header>
                <h2>预览</h2>
                <p>可以点，可以拖，和导出的网页一样</p>
              </header>
              {lit && isTask(lit) && (
                <style>{`.wpub .pv .row[data-task="${Number(lit.slice(5))}"] { background: var(--blue-fill); }`}</style>
              )}
              <div className={`pv${mode === 'cover' ? ' in-cover' : ''}`}>
                <WorkReport
                  report={pub.report}
                  commits={commits.state === 'loading' ? commits : pub.commits}
                  pub
                  timeZone="UTC"
                  onModeChange={setMode}
                />
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function draftLabel(subject: ReportSubject, source: string, text: string): ReportLabel {
  return {
    subject,
    source,
    text,
    confirmedText: null,
    hidden: false,
    check: false,
    allowed: false,
    by: 'user',
    updatedAt: '',
  };
}

/** A title in 「可以放出」 the command line may put out: confirmed with the text it has now. */
const confirmed = (row: Row) => row.state === 'ready' && row.label?.confirmedText === row.label?.text;

/**
 * 命令行导出 (kb/plans/2026-12-18-work-report-cli「3. 公开版只放出确认过的标题」): the command line's public
 * version puts out only the titles confirmed here, by their text then; a new or changed one waits for the
 * next click. Works on the saved titles, which are what the Server compares.
 */
function Cli(props: {
  rows: Row[];
  busy: boolean;
  onConfirm: (labels: { subject: ReportSubject; text: string }[]) => void;
  onRevoke: () => void;
}) {
  const ready = props.rows.filter((r) => r.state === 'ready');
  const done = ready.filter(confirmed).length;
  const left = ready.filter((r) => !confirmed(r));
  const confirm = () => props.onConfirm(left.map((r) => ({ subject: r.subject, text: r.label!.text! })));
  return (
    <section className="pub-cli" aria-label="命令行导出">
      <h2>命令行导出</h2>
      <p>Agent 用命令行导出公开版时，只放出你在这里确认过的标题，别的写成「{HIDDEN_TASK}」。</p>
      {ready.length === 0 ? (
        <b>「可以放出」里还没有标题</b>
      ) : done === 0 ? null : left.length ? (
        <b>有 {left.length} 条是新的或改过的，命令行不会放出</b>
      ) : (
        <b>「可以放出」的 {done} 条都确认过了，命令行导出时会放出</b>
      )}
      {ready.length > 0 && (
        <div className="do">
          {left.length > 0 && (
            <button type="button" className="btn main" disabled={props.busy} onClick={confirm}>
              {done === 0 ? `确认这 ${left.length} 条可以由命令行公开` : `确认这 ${left.length} 条`}
            </button>
          )}
          {done > 0 && (
            <button type="button" className="btn" disabled={props.busy} onClick={props.onRevoke}>
              不再让命令行公开这些标题
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** 正在改写标题: what this run has written so far, out of what it was asked. */
function Running({ data, unlabeled }: { data: CoordinatorWorkReportResponse; unlabeled: number }) {
  const since = data.rewrite?.startedAt;
  const done = since ? data.labels.filter((l) => l.by === 'agent' && l.updatedAt >= since).length : 0;
  const total = done + unlabeled;
  return (
    <div className="pub-running" role="status">
      <b>{since && total > 0 ? `正在改写标题，已经写好 ${done} 条，共 ${total} 条` : '正在改写标题'}</b>
      <div className="meter" aria-hidden>
        <i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
      </div>
      <p>可以先离开，写好了这里会直接显示预览。</p>
    </div>
  );
}

interface Acts {
  type: (row: Row, text: string) => void;
  commit: (row: Row) => void;
  hide: (row: Row) => void;
  show: (row: Row) => void;
  allow: (row: Row) => void;
}

function Groups(props: {
  rows: Row[];
  drafts: ReadonlyMap<ReportSubject, string>;
  act: Acts;
  unlabeled: number;
  onRewrite: () => void;
}) {
  const by = (g: Group) => props.rows.filter((r) => GROUP[r.state] === g);
  const todo = by('todo'),
    miss = by('miss'),
    ok = by('ok'),
    hid = by('hid');
  const item = (r: Row) => <Item key={r.subject} row={r} draft={props.drafts.get(r.subject)} act={props.act} />;
  return (
    <>
      {todo.length > 0 && (
        <>
          <h2>要你看一眼，{todo.length} 条</h2>
          <p>直接改字，或者选一个按钮</p>
          {todo.map(item)}
        </>
      )}
      {miss.length > 0 && (
        <>
          <h2>没有改写出来，{miss.length} 条</h2>
          <p>
            {props.unlabeled > 0 ? (
              <>
                可以自己写，也可以
                <button type="button" className="ref" onClick={props.onRewrite}>
                  让 Agent 再试一次
                </button>
              </>
            ) : (
              '自己写一句，空着就不写出去'
            )}
          </p>
          {miss.map(item)}
        </>
      )}
      <h2>可以放出，{ok.length} 条</h2>
      <p>点标题就能改</p>
      {ok.map(item)}
      {hid.length > 0 && (
        <>
          <h2>隐藏了，{hid.length} 条</h2>
          <p>时刻和时长还在，标题不写</p>
          {hid.map(item)}
        </>
      )}
    </>
  );
}

function Item({ row, draft, act }: { row: Row; draft: string | undefined; act: Acts }) {
  const group = GROUP[row.state];
  const src = (
    <p className="src" title={row.source}>
      {prefix(row.subject)} {row.source}
    </p>
  );
  if (group === 'hid')
    return (
      <div className="item hid" data-subject={row.subject}>
        <div className="edit">
          <span>{shownAs(row.subject)}</span>
          <button type="button" className="quick" onClick={() => act.show(row)}>
            恢复
          </button>
        </div>
        {src}
      </div>
    );
  const text = draft ?? row.label?.text ?? '';
  const length = titleLength(text);
  const hit = row.label?.allowed ? undefined : row.hits[0];
  const long = row.length > 24;
  return (
    <div className={`item ${group}`} data-subject={row.subject}>
      {group === 'todo' && (
        <p className="why">
          {hit ? (
            <>
              里面有{FOUND[hit.kind]} <mark>{row.label?.text?.slice(hit.start, hit.end)}</mark>
            </>
          ) : long ? (
            '超过 24 个字，改短一点'
          ) : (
            '请看一眼，能不能公开'
          )}
        </p>
      )}
      <div className="edit">
        <input
          value={text}
          aria-label={inputName(row)}
          placeholder={`写一句，空着就${shownAs(row.subject)}`}
          onChange={(e) => act.type(row, e.target.value)}
          onBlur={() => act.commit(row)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) act.commit(row);
          }}
        />
        <span className={`n${length > 24 ? ' over' : ''}`}>{length} / 24</span>
        {group === 'ok' && row.label?.confirmedText === text && (
          <span className="mark" title="命令行导出公开版时会放出这条">
            已确认
          </span>
        )}
        {group === 'ok' && row.subject !== 'coordinator' && (
          <button type="button" className="quick" onClick={() => act.hide(row)}>
            隐藏
          </button>
        )}
      </div>
      {src}
      {group === 'todo' && (
        <div className="do">
          {!long && (
            <button type="button" className="btn" onClick={() => act.allow(row)}>
              {hit ? '就这样放' : '可以公开'}
            </button>
          )}
          <button type="button" className="btn" onClick={() => act.hide(row)}>
            隐藏
          </button>
        </div>
      )}
    </div>
  );
}
