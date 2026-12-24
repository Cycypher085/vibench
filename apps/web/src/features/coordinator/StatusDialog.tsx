import { ArrowLeft } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { formatClock } from '@/lib/format.ts';
import type { CoordinatorWork } from './CoordinatorWorkPage.tsx';
import { DetailDialog, useLeaving } from './DetailDialog.tsx';
import { GoQuestion, Inline, type Preview, RecordLinks, Rich } from './parts.tsx';
import { useStable } from './stable.ts';

// The Status whole (kb/plans/2026-12-23-status-dialog/index.md): what the work is for stays in sight, under it one
// of the other two parts. The same dialog as a Task's or a Flag's; what is named in it opens in its place.

export type StatusTab = 'summary' | 'next';

/** Where the reader is in it: the tab, and how far down each. Held outside, for the way back from a record. */
export interface StatusPlace {
  tab: StatusTab;
  top: Record<StatusTab, number>;
}

const TABS = [
  { of: 'summary', title: '进展', none: 'Coordinator 还没写进展' },
  { of: 'next', title: '下一步', none: 'Coordinator 还没写下一步' },
] as const;

interface Props {
  work: CoordinatorWork;
  place: StatusPlace;
  close: () => void;
  opener: HTMLElement | null;
  /** Closes it, and on the phone what is open under it. */
  leave: () => void;
  /** Back from a record that took its place. */
  still?: boolean;
  /** Shows a record in its place, or takes the user (`leaveFor`) to where a Question is answered. */
  select: (id: string, leaveFor: (go: () => void) => void) => void;
  links: { phone: boolean; previews: ReadonlyMap<string, Preview> };
  visit: (name: string) => void;
}

export function StatusDialog({ work, place, close, opener, leave, still, select, links, visit }: Props) {
  const { goal, updatedAt, ...parts } = work.status;
  const { leaveFor, restoreFocus } = useLeaving(leave, opener);
  const [tab, setTab] = useState(place.tab);
  const drawn = { workers: work.workers, onWorker: useStable(visit) };
  const open = (id: string) => select(id, leaveFor);
  return (
    <DetailDialog
      title="Status"
      close={close}
      opener={opener}
      restoreFocus={restoreFocus}
      wide
      still={still}
      status={
        updatedAt && (
          <span className="text-[13px] text-neutral-500 dark:text-neutral-400">{formatClock(updatedAt)} 更新</span>
        )
      }
    >
      <GoQuestion value={(n) => open(`Q${n}`)}>
        <RecordLinks value={{ ...links, open }}>
          <Tabs.Root
            className="crd sd"
            value={tab}
            onValueChange={(value) => {
              place.tab = value as StatusTab;
              setTab(place.tab);
            }}
          >
            {goal ? (
              <div className="sd-goal">
                <p className="lbl">目标</p>
                <p>
                  <Inline text={goal} {...drawn} />
                </p>
              </div>
            ) : null}
            <Tabs.List className="sd-tabs" aria-label="Status 的内容">
              {TABS.map(({ of, title }) => (
                <Tabs.Trigger key={of} value={of}>
                  {title}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <div className="sd-pages">
              {TABS.map(({ of, none }) => (
                <Page key={of} of={of} place={place}>
                  {parts[of] ? <Rich text={parts[of]} {...drawn} /> : <p className="sec-empty">{none}</p>}
                </Page>
              ))}
            </div>
          </Tabs.Root>
        </RecordLinks>
      </GoQuestion>
    </DetailDialog>
  );
}

/** Both are drawn, one over the other: the dialog is as tall as the taller, and each keeps how far it was read. */
function Page({ of, place, children }: { of: StatusTab; place: StatusPlace; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current!;
    element.scrollTop = place.top[of];
    return () => {
      place.top[of] = element.scrollTop;
    };
  }, []);
  return (
    <Tabs.Content ref={box} value={of} forceMount className="sd-page st-md">
      {children}
    </Tabs.Content>
  );
}

/** In the head of a record opened from the Status. */
export function BackToStatus({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      aria-label="返回 Status"
      className="-ml-2.5 inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700"
      onClick={onBack}
    >
      <ArrowLeft size={15} />
      Status
    </button>
  );
}
