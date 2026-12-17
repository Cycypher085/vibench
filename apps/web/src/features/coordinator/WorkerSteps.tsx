import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet.tsx';
import type { AssistantTextItem, Item, ToolCallItem } from '@/lib/api/types.ts';
import { stepGroups, stepSummary, stepTime, stepWords, type StepGroup } from '@/lib/worker-steps.ts';
import { callStateLabel } from '@/lib/timeline.ts';
import { formatClock } from '@/lib/format.ts';
import { Ic } from './parts.tsx';
import './worker-steps.css';

type Target = { call: ToolCallItem } | { group: StepGroup };
type Preview = Target & { anchor: HTMLElement; pinned: boolean };
type Fold = 'said' | 'calls' | 'run';
interface Actions {
  selected?: number;
  /** Whether the user opened any of these steps' fold. */
  isOpen: (fold: Fold, steps: readonly Item[]) => boolean;
  setOpen: (fold: Fold, steps: readonly Item[], open: boolean) => void;
  hover: (target: Target, anchor: HTMLElement) => void;
  leave: () => void;
  pin: (call: ToolCallItem, anchor: HTMLElement) => void;
  expand: () => void;
}
const Details = createContext<Actions>(null!);

// One preview for the entire session. Resolve a pinned call against the current timeline on every
// update: its result can arrive while the user is reading it, even after it moves into a group.
export function StepDetails({
  phone,
  items,
  renderCall,
  hold,
  moved,
  children,
}: {
  phone: boolean;
  items: readonly Item[];
  renderCall?: (call: ToolCallItem) => ReactNode;
  hold: () => void;
  /** What was opened or closed moved the lines without a scroll: the reader's place is taken anew. */
  moved: () => void;
  children: ReactNode;
}) {
  const [shown, show] = useState<Preview | null>(null);
  // By step, and here: older steps read in front of a turn or a run of steps make it a new one to React,
  // and what the user opened in it must not fold up as they read.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const content = useRef<HTMLDivElement>(null);
  const [expansion, expanded] = useReducer((n: number) => n + 1, 0);
  // Don't scroll past the newly opened list, but keep following if it all fits.
  useLayoutEffect(() => {
    const pane = content.current?.closest('.session-scroll');
    if (expansion && pane && pane.scrollHeight - pane.scrollTop - pane.clientHeight > 24) hold();
  }, [expansion, hold]);
  useLayoutEffect(moved, [opened, moved]);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const close = () => {
    cancel();
    show(null);
  };
  const leave = () => {
    cancel();
    timer.current = window.setTimeout(() => show((held) => (held?.pinned ? held : null)), 180);
  };
  const call =
    shown && 'call' in shown
      ? items.find((item): item is ToolCallItem => item.id === shown.call.id && item.kind === 'tool_call')
      : undefined;
  const actions: Actions = {
    selected: call?.id,
    isOpen: (fold, steps) => steps.some((step) => opened.has(`${fold} ${step.id}`)),
    setOpen(fold, steps, open) {
      const next = new Set(opened);
      for (const step of steps) {
        if (open) next.add(`${fold} ${step.id}`);
        else next.delete(`${fold} ${step.id}`);
      }
      setOpened(next);
    },
    hover(target, anchor) {
      cancel();
      if (!phone && !shown?.pinned) show({ ...target, anchor, pinned: false });
    },
    leave,
    pin(next, anchor) {
      cancel();
      show(shown?.pinned && call?.id === next.id ? null : { call: next, anchor, pinned: true });
    },
    expand() {
      expanded();
      close();
    },
  };
  const detail = call && (
    <div key={call.id} className="step-detail">
      <div className="step-heading">
        <Tool call={call} />
        <span className={call.state === 'error' ? 'red' : ''}>{stateLabel(call)}</span>
        <Duration call={call} />
        <span>{formatClock(call.createdAt)}</span>
        <button type="button" aria-label="关闭步骤详情" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {renderCall?.(call) ?? <pre>{stepWords(call).object}</pre>}
    </div>
  );
  return (
    <Details.Provider value={actions}>
      <div ref={content} className="sitems">
        {children}
      </div>
      {phone
        ? shown?.pinned &&
          detail && (
            <Sheet
              open
              onOpenChange={(open) => {
                if (!open) close();
              }}
            >
              <SheetContent
                className="worker-sheet"
                aria-describedby={undefined}
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  shown.anchor.focus({ preventScroll: true });
                }}
              >
                <SheetTitle className="sr-only">步骤详情</SheetTitle>
                {detail}
              </SheetContent>
            </Sheet>
          )
        : shown && (
            <SideCard shown={shown} close={close} enter={cancel} leave={leave}>
              {'group' in shown ? (
                <>
                  {shown.group.calls.slice(0, 14).map((step) => (
                    <Step key={step.id} call={step} preview />
                  ))}
                  {shown.group.calls.length > 14 && <p>还有 {shown.group.calls.length - 14} 步，点开这一行看全部</p>}
                </>
              ) : (
                detail
              )}
              <p>{shown.pinned ? '已固定，按 Esc 关闭' : 'group' in shown ? '点击工具行展开' : '点击步骤固定详情'}</p>
            </SideCard>
          )}
    </Details.Provider>
  );
}

function SideCard({
  shown,
  close,
  enter,
  leave,
  children,
}: {
  shown: Preview;
  close: () => void;
  enter: () => void;
  leave: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = panel.current!;
    const column = card.closest('.right')!;
    const place = () => {
      const right = Math.min(column.getBoundingClientRect().left, window.innerWidth) - 10;
      card.style.width = Math.min(520, right - 12) + 'px';
      card.style.right = window.innerWidth - right + 'px';
      // The command may have finished and folded into its group since it was pinned.
      const top = shown.anchor.isConnected ? shown.anchor.getBoundingClientRect().top - 30 : card.offsetTop;
      card.style.top = Math.max(12, Math.min(top, window.innerHeight - 12 - card.offsetHeight)) + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    observer.observe(column);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [shown]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !shown.anchor.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [shown, close]);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={'group' in shown ? '步骤预览' : '步骤详情'}
      className="step-side"
      data-pinned={shown.pinned}
      onPointerEnter={enter}
      onPointerLeave={leave}
    >
      {children}
    </div>
  );
}

const stateLabel = (call: ToolCallItem) => (call.state === 'error' ? '失败' : callStateLabel(call.state));

function Duration({ call }: { call: ToolCallItem }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (call.state !== 'running') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [call.state]);
  const time = stepTime(call, now);
  return time ? <span className="step-time">{time}</span> : null;
}

function Tool({ call }: { call: ToolCallItem }) {
  const { kind, tool } = stepWords(call);
  return (
    <span className="step-tool" data-kind={kind}>
      {tool}
    </span>
  );
}

function Step({ call, preview = false }: { call: ToolCallItem; preview?: boolean }) {
  const details = useContext(Details);
  const { object, added, removed } = stepWords(call);
  const row = (
    <>
      <span className="step-mark" aria-label={stateLabel(call)} />
      <Tool call={call} />
      <span className="step-object">{object}</span>
      {added !== undefined && (
        <span className="step-counts">
          <span>+{added}</span> <span>−{removed}</span>
        </span>
      )}
      {call.state === 'error' && <span className="red">失败</span>}
      {call.state === 'unfinished' && <span>未完成</span>}
      <Duration call={call} />
    </>
  );
  if (preview)
    return (
      <div className="worker-step" data-state={call.state}>
        {row}
      </div>
    );
  return (
    <button
      type="button"
      className="worker-step"
      data-anchor={`step-${call.id}`}
      data-state={call.state}
      aria-expanded={call.id === details.selected}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') details.hover({ call }, e.currentTarget);
      }}
      onPointerLeave={details.leave}
      onClick={(e) => details.pin(call, e.currentTarget)}
    >
      {row}
    </button>
  );
}

function Segment({ group }: { group: StepGroup }) {
  const { said, calls } = group;
  const details = useContext(Details);
  const full = said !== null && details.isOpen('said', [said]);
  const open = details.isOpen('calls', calls);
  const failures = calls.filter((call) => call.state === 'error').length;
  return (
    <div className="step-group" data-anchor={group.id}>
      {said && (
        <button
          type="button"
          className="step-said"
          aria-expanded={full}
          onClick={() => {
            if (!full) details.expand();
            details.setOpen('said', [said], !full);
          }}
        >
          {said.text}
        </button>
      )}
      {calls.length > 0 && (
        <button
          type="button"
          className="step-summary"
          aria-expanded={open}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse' && !open) details.hover({ group }, e.currentTarget);
          }}
          onPointerLeave={details.leave}
          onClick={() => {
            if (!open) details.expand();
            details.setOpen('calls', calls, !open);
          }}
        >
          <Ic name="chev" />
          <span className="step-gist">
            {stepSummary(calls).map(({ kind, tool, objects }) => (
              <span key={tool}>
                <span className="step-tool" data-kind={kind}>
                  {tool}
                </span>{' '}
                {objects.join(', ')}
              </span>
            ))}
          </span>
          <span>
            {failures > 0 && <span className="red">{failures} 次失败 · </span>}
            {calls.length} 步
          </span>
        </button>
      )}
      {open && (
        <div className="step-list">
          {calls.map((call) => (
            <Step key={call.id} call={call} />
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkerSteps({ steps, live }: { steps: (ToolCallItem | AssistantTextItem)[]; live: boolean }) {
  const details = useContext(Details);
  const { groups, hidden, current } = stepGroups(steps, live, details.isOpen('run', steps));
  return (
    <div className="worker-steps">
      {hidden.count > 0 && (
        <button
          type="button"
          className="step-more"
          onClick={() => {
            details.expand();
            details.setOpen('run', steps, true);
          }}
        >
          前面还有 {hidden.count} 段，{hidden.calls} 步
        </button>
      )}
      {groups.map((group) => (
        <Segment key={group.id} group={group} />
      ))}
      {current.length > 0 && (
        <div className="step-list">
          {current.map((call) => (
            <Step key={call.id} call={call} />
          ))}
        </div>
      )}
    </div>
  );
}
