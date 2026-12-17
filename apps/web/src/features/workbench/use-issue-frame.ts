import { togglePart } from '@/lib/turn-report.ts';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Issue } from '@/lib/api/types.ts';
import type { Seek } from './use-locate.ts';
import type { IssueLinks, WorkbenchFrame } from './workbench-context.ts';

/** The turns of the session pane the user opened, which the page holds for its issue column and pane. */
export type OpenedTurns = Pick<
  WorkbenchFrame,
  'openedParts' | 'togglePart' | 'openedTurns' | 'toggleTurn' | 'openTurns'
>;

/** The issue's activity showing only what was said, as this browser remembers it. */
export type ActivityDetails = Pick<WorkbenchFrame, 'activityDetailsHidden' | 'setActivityDetailsHidden'>;

/** The turns the user opened, held until the page goes: none are open at first. */
export function useOpenedTurns(): OpenedTurns {
  const [openedTurns, setOpenedTurns] = useState<ReadonlySet<number>>(() => new Set());
  const [openedParts, setParts] = useState<ReadonlySet<string>>(() => new Set());
  return {
    openedParts,
    togglePart: (key) => setParts((held) => togglePart(held, key)),
    openedTurns,
    toggleTurn: (firstItemId) =>
      setOpenedTurns((held) => {
        const next = new Set(held);
        if (!next.delete(firstItemId)) next.add(firstItemId);
        return next;
      }),
    openTurns: (firstItemIds) =>
      setOpenedTurns((held) => (firstItemIds.every((id) => held.has(id)) ? held : new Set([...held, ...firstItemIds]))),
  };
}

/** Keeps trying to put the cursor in the composer for a few frames: the pane it is in may still be opening. */
export function focusSoon(focus: { current: (() => void) | undefined }, tries = 20) {
  requestAnimationFrame(() => {
    if (focus.current) focus.current();
    else if (tries > 0) focusSoon(focus, tries - 1);
  });
}

/** What the page puts around the issue column and the session pane, and what it hands the pane. */
export interface IssueFrame {
  frame: WorkbenchFrame;
  /** The session the user picked (`?session=`); undefined follows the main session. */
  pinned: string | undefined;
  /** Shows this session in the pane, undefined the main one; a find still under way is dropped. */
  pin: (sessionId: string | undefined) => void;
  /** The entry of a session asked for from the issue's activity, until the session pane settles it. */
  seek: Seek | undefined;
  seekDone: (nonce: number) => void;
}

/**
 * The frame of an issue shown as its issue column beside (or with a drawer of) its session pane: the
 * Workbench's detail area, and the issue page on a desktop. The session shown is kept in the address
 * (`?session=`) across a reload, none following the main session; an entry asked for from the
 * activity is found in the pane (`seek`); 回复 goes back to the newest session and puts the cursor
 * in its composer. `openSessionPane` unfolds the pane or opens the drawer first, where there is one;
 * `openSession` is the issue header's 会话, for a drawer. The page holds the opened turns (`turns`)
 * and the activity's details (`activity`), which outlive one issue in the Workbench.
 */
export function useIssueFrame({
  issue,
  links,
  sessionBeside,
  openSessionPane = () => {},
  openSession = () => {},
  turns,
  activity,
}: {
  issue: Issue | undefined;
  links: IssueLinks;
  sessionBeside: boolean;
  openSessionPane?: () => void;
  openSession?: () => void;
  turns: OpenedTurns;
  activity: ActivityDetails;
}): IssueFrame {
  const composerFocus = useRef<(() => void) | undefined>(undefined);
  // The session the user picked, kept in the address (?session=) across a reload; none follows the
  // main session. Another issue opens without it: its links do not carry it.
  const [search, setSearch] = useSearchParams();
  const pinned = search.get('session') ?? undefined;
  const setPinned = (sessionId: string | undefined) =>
    setSearch(
      (held) => {
        const changed = new URLSearchParams(held);
        if (sessionId === undefined || sessionId === issue?.run.session?.id) changed.delete('session');
        else changed.set('session', sessionId);
        return changed;
      },
      { replace: true },
    );
  const [seek, setSeek] = useState<Seek>();
  const asked = useRef(0);
  // The user picked another session: a find still under way is dropped, not resumed later.
  const pin = (sessionId: string | undefined) => {
    setPinned(sessionId);
    setSeek(undefined);
  };
  useEffect(() => {
    if (issue && pinned && !issue.run.sessions.some((s) => s.id === pinned) && issue.run.session?.id !== pinned) {
      setPinned(undefined);
      setSeek(undefined);
    }
  }, [issue, pinned]);

  const frame: WorkbenchFrame = {
    links,
    sessionBeside,
    reply: () => {
      openSessionPane();
      // The newest session has the composer.
      setPinned(undefined);
      focusSoon(composerFocus);
    },
    openSession,
    sessionId: pinned,
    selectSession: pin,
    showSession: (sessionId) => {
      openSessionPane();
      pin(sessionId);
    },
    locate: (target) => {
      openSessionPane();
      setPinned(target.sessionId);
      asked.current += 1;
      setSeek(
        target.itemId === null
          ? undefined
          : { sessionId: target.sessionId, itemId: target.itemId, nonce: asked.current },
      );
    },
    composerFocus,
    ...activity,
    ...turns,
  };
  return {
    frame,
    pinned,
    pin,
    seek,
    seekDone: (nonce) => setSeek((held) => (held?.nonce === nonce ? undefined : held)),
  };
}
