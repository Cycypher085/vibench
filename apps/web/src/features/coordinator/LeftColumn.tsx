import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import type {
  CoordinatorArtifact,
  CoordinatorDecision,
  CoordinatorDetail,
  CoordinatorFlag,
  CoordinatorTaskVNext,
} from '../../lib/api/types.ts';
import type { WorkerView } from '../../lib/coordinator-view.ts';
import { decisionMark, flagRows, shortSpan, taskLine, taskRows } from '../../lib/coordinator-work.ts';
import { formatClock, formatFull } from '../../lib/format.ts';
import { HoverTip } from './HoverTip.tsx';
import { ArtifactSection } from './Artifacts.tsx';
import { Ic, Inline, onControl, Rich, Section, TaskIcon } from './parts.tsx';
import { type ListToggle, WorkHead } from './WorkHead.tsx';

// The left column of the work page (ui/02-work.md「左栏」): the Coordinator's five components.

interface Props {
  closeGlobal?: () => void;
  phone: boolean;
  onRecord: (id: string) => void;
  title: string | null;
  status: CoordinatorDetail['status'];
  flags: readonly CoordinatorFlag[];
  tasks: readonly CoordinatorTaskVNext[];
  decisions: readonly CoordinatorDecision[];
  artifacts: readonly CoordinatorArtifact[];
  workers: readonly WorkerView[];
  /** Tasks that just changed, drawn with a short flash. */
  fresh: ReadonlySet<number>;
  /** The Flag the user came for: scrolled to and flashed. */
  focusFlag?: number | null;
  /** The Task the user went to from a Worker's chip: scrolled to and flashed. */
  focusTask?: number | null;
  now: Date;
  onHome?: () => void;
  /** Every Coordinator over this one; the column stays under it, out of reach. */
  list?: ListToggle;
  settings: ReactNode;
  onWorker: (name: string) => void;
}

export function LeftColumn({
  closeGlobal,
  phone,
  onRecord,
  title,
  status,
  flags,
  tasks,
  decisions,
  artifacts,
  workers,
  fresh,
  focusFlag = null,
  focusTask = null,
  now,
  onHome,
  list,
  settings,
  onWorker,
}: Props) {
  const swipe = useRef<number | null>(null);
  const rows = taskRows(tasks);
  const openFlags = flagRows(flags);
  const visibleFlag = openFlags.some((flag) => flag.n === focusFlag);
  const focused = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visibleFlag) focused.current?.scrollIntoView({ block: 'nearest' });
  }, [focusFlag, visibleFlag]);
  const taskFocused = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusTask !== null) taskFocused.current?.scrollIntoView({ block: 'nearest' });
  }, [focusTask]);
  // Keep the fold state when the first Flag opens or the last one closes.
  const flagsSection = (
    <Section key="flags" title="Flags" count={openFlags.length} reveal={focusFlag}>
      {openFlags.length === 0 ? (
        <p className="sec-empty">没有 Flag</p>
      ) : (
        <div className="rows">
          {openFlags.map((flag) => (
            <button
              type="button"
              aria-haspopup="dialog"
              key={flag.n}
              ref={flag.n === focusFlag ? focused : undefined}
              className={`row${flag.n === focusFlag ? ' fresh' : ''}`}
              data-flag={`F${flag.n}`}
              onClick={() => onRecord(`F${flag.n}`)}
            >
              <span className={`ico${flag.blocking ? ' amber' : ''}`}>
                <Ic name="flag" />
              </span>
              <span className="main">
                <span className="t1">
                  <span className="id">F{flag.n}</span>
                  {flag.title}
                </span>
                <span className="t2">
                  {flag.blocking ? <span className="amber">挡着工作 · </span> : null}
                  {flag.impact}
                </span>
              </span>
              <span className="tm">{shortSpan(flag.createdAt, now)}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
  return (
    <aside className="col left" aria-label="Coordinator 的 component" inert={list?.open}>
      {phone ? (
        <header className="head">
          <h1>全局</h1>
        </header>
      ) : (
        <WorkHead title={title} onHome={onHome} list={list} />
      )}
      <div
        className="scroll lbody"
        onTouchStart={(event) => {
          const el = event.currentTarget;
          swipe.current =
            closeGlobal && el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? event.touches[0]!.clientY : null;
        }}
        onTouchEnd={(event) => {
          if (swipe.current !== null && swipe.current - event.changedTouches[0]!.clientY > 54) closeGlobal?.();
          swipe.current = null;
        }}
      >
        <Section title="Status" meta={status.updatedAt ? `${formatClock(status.updatedAt)} 更新` : null}>
          <StatusBody status={status} workers={workers} onWorker={onWorker} />
        </Section>
        {openFlags.length > 0 && flagsSection}
        <Section title="Tasks" count={rows.open.length + rows.finished.length} reveal={focusTask}>
          <TaskList
            rows={rows}
            fresh={fresh}
            focus={focusTask}
            focused={taskFocused}
            flags={flags}
            now={now}
            onRecord={onRecord}
          />
        </Section>
        <ArtifactSection workers={workers} artifacts={artifacts} now={now} />
        {openFlags.length === 0 && flagsSection}
        <Section title="Decisions" count={decisions.length}>
          {decisions.length === 0 ? (
            <p className="sec-empty">还没有 Decision</p>
          ) : (
            <div className="rows">
              {decisions.map((decision) => (
                <HoverTip key={decision.n} tip={formatFull(decision.createdAt)}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className="row noico solo"
                    onClick={() => onRecord(`D${decision.n}`)}
                  >
                    <span className="main">
                      <span className="t1">
                        <span className="id">D{decision.n}</span>
                        {decision.chose}
                      </span>
                      <span className="t2">
                        {decisionMark(decision) ? <span className="by">{decisionMark(decision)}</span> : null}
                        {decision.why}
                      </span>
                    </span>
                  </button>
                </HoverTip>
              ))}
            </div>
          )}
        </Section>
        {settings}
      </div>
    </aside>
  );
}

function StatusBody({
  status,
  workers,
  onWorker,
}: {
  status: CoordinatorDetail['status'];
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
}) {
  const [full, setFull] = useState(false);
  if (!status.goal && !status.summary && !status.next)
    return <p className="sec-empty">Coordinator 写了 Status 会出现在这里</p>;
  return (
    <div className="st">
      {status.goal ? (
        <p className="st-goal">
          <Inline text={status.goal} workers={workers} onWorker={onWorker} />
        </p>
      ) : null}
      {status.summary ? (
        <div
          className={`st-sum st-md${full ? '' : ' clamp'}`}
          onClick={(event) => {
            if (!onControl(event.target)) setFull(!full);
          }}
        >
          <Rich text={status.summary} workers={workers} onWorker={onWorker} />
        </div>
      ) : null}
      {status.next ? (
        <div className="st-next">
          <p className="lbl">下一步</p>
          <div className="st-md">
            <Rich text={status.next} workers={workers} onWorker={onWorker} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TaskList({
  onRecord,
  rows,
  fresh,
  focus,
  focused,
  flags,
  now,
}: {
  rows: ReturnType<typeof taskRows>;
  fresh: ReadonlySet<number>;
  focus: number | null;
  focused: RefObject<HTMLButtonElement | null>;
  onRecord: (id: string) => void;
  flags: readonly CoordinatorFlag[];
  now: Date;
}) {
  const [showDone, setShowDone] = useState(false);
  const finishedTarget = rows.finished.some(({ task }) => task.n === focus);
  useEffect(() => {
    if (finishedTarget) setShowDone(true);
  }, [focus, finishedTarget]);
  useEffect(() => {
    if (showDone && focus) focused.current?.scrollIntoView({ block: 'nearest' });
  }, [showDone, focus, focused]);
  if (rows.open.length + rows.finished.length === 0)
    return <p className="sec-empty">Coordinator 拆出的 Task 会出现在这里</p>;
  const row = ({ task, depth, last }: (typeof rows.open)[number]) => {
    const { blockedBy, text: second } = taskLine(task, flags);
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => onRecord(`T${task.n}`)}
        key={task.n}
        ref={task.n === focus ? focused : undefined}
        className={`row${depth > 0 ? ` child${last ? '' : ' mid'}` : ''}${fresh.has(task.n) || task.n === focus ? ' fresh' : ''}`}
        data-task={`T${task.n}`}
      >
        <span className="ico">
          <TaskIcon task={task} />
        </span>
        <span className="main">
          <span className="t1">
            <span className="id">T{task.n}</span>
            {task.title}
          </span>
          {blockedBy !== null || second ? (
            <span className="t2">
              {blockedBy !== null ? (
                <span className="amber">
                  被 F{blockedBy} 挡住{second ? ' · ' : ''}
                </span>
              ) : null}
              {second}
            </span>
          ) : null}
        </span>
        <span className="tm">{shortSpan(task.statusSince, now)}</span>
      </button>
    );
  };
  return (
    <>
      <div className="rows">{rows.open.map(row)}</div>
      {rows.finished.length > 0 ? (
        <>
          <button
            type="button"
            className={`foldrow${showDone ? ' open' : ''}`}
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            <Ic name="chev" />
            已完成 {rows.finished.length}
          </button>
          {showDone ? <div className="rows">{rows.finished.map(row)}</div> : null}
        </>
      ) : null}
    </>
  );
}
