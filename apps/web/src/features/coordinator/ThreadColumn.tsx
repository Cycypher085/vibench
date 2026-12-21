import {
  type ComponentProps,
  Fragment,
  type KeyboardEvent,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { ArrowDown, ArrowUp, ChevronLeft, PanelsTopLeft, X } from 'lucide-react';
import type { MobileWork } from './use-mobile-work.ts';
import { MobileActions, Progress } from './MobileWork.tsx';
import { useLastReadMark, useMobileReading } from './use-mobile-reading.ts';
import { useDesktopReading } from './use-desktop-reading.ts';
import { useFollowEnd } from '../workbench/use-follow-end.ts';
import type { CoordinatorDetail, CoordinatorQuestion } from '../../lib/api/types.ts';
import { SentMessage } from './SentMessage.tsx';
import { CancelButton, CancelledLine } from './CancelMessage.tsx';
import { type DraftStore, hasContent, sendButton, sendHold } from '../../lib/coordinator-draft.ts';
import {
  COMMANDS,
  type CommandKey,
  fillStart,
  mentionCandidates,
  mentionQuery,
  mentionWorker,
  slashCandidates,
} from '../../lib/coordinator-mention.ts';
import { overviewReturned } from '../../lib/coordinator-overview-card.ts';
import { sentDirectNote } from '../../lib/coordinator-talk.ts';
import {
  blockHalt,
  type CoordinatorLife,
  headlineIcon,
  type HeldSwitch,
  heldSwitch,
  heldSwitchWords,
  queuedCaption,
  type RouterNotice,
  routerNotice,
  type RouterSwitchAnswer,
  workHeadline,
} from '../../lib/coordinator-lifecycle.ts';
import type { AnswerFailure } from '../../lib/coordinator-answer-draft.ts';
import { foldActions, foldPieces, foldWrites, isFold } from '../../lib/coordinator-fold.ts';
import {
  answerLines,
  askLabel,
  answerRange,
  questionGroups,
  questionNumber,
  type QuestionGroup,
} from '../../lib/coordinator-question.ts';
import {
  type ActionRow,
  asksQuestion,
  countWords,
  sentDirectTo,
  talkWords,
  type DrawnPiece,
  excerpt,
  firstLine,
  heldWords,
  isCancelled,
  pendingSwitchRequest,
  retriedStops,
  systemDetail,
  systemWords,
  systemWraps,
  toolLabel,
  type ThreadCancelled,
  type ThreadEntry,
  type ThreadGap,
  type ThreadInput,
  threadView,
  withGaps,
} from '../../lib/coordinator-thread.ts';
import { restartWords, type ThreadRestart } from '../../lib/coordinator-restart.ts';
import { workerFacts } from '../../lib/coordinator-work.ts';
import type { WorkerView } from '../../lib/coordinator-view.ts';
import { routerAuthWarning } from '../../lib/claude-provider.ts';
import { commandFailure } from '../../lib/coordinator-error.ts';
import { reminderBar } from '../../lib/coordinator-reminders.ts';
import { issueCall, workerCallLine } from '../../lib/coordinator-issue-card.ts';
import { firstMessage } from '../../lib/deck-work.ts';
import { cardState, latestRecap, type RecapState, recapState } from '../../lib/coordinator-recap.ts';
import { timeMarks } from '../../lib/coordinator-time-marks.ts';
import { myMessages, newBelow } from '../../lib/coordinator-my-messages.ts';
import { redrawn } from '../../lib/redraws.ts';
import type { CoordinatorActions, CoordinatorWork } from './CoordinatorWorkPage.tsx';
import { ArtifactChips } from './Artifacts.tsx';
import { CallFolds, FoldedCalls, useCallFolds } from './CallFold.tsx';
import { useEntryState } from '../../app/entry-memory.ts';
import { OpenIssueDialog } from './open-issue.ts';
import { IssueCallCard } from './IssueCard.tsx';
import { FileLinks, type MessageFileLinks } from './MessageFiles.tsx';
import { HoverTip, ThreadTips } from './HoverTip.tsx';
import { CopyReply, ThreadToday, TimeMarkLine, useToday, When } from './thread-time.tsx';
import { MessageRail } from './MessageRail.tsx';
import { MineButton, type MineReading, MineSheet } from './MyMessages.tsx';
import {
  Ic,
  Inline,
  LiveWorkers,
  MentionWorker,
  NamedWords,
  Rich,
  submits,
  useNamedWorkers,
  WorkerLabel,
  WorkerName,
  WorkerRef,
} from './parts.tsx';
import { useKept, useStable, useStableOptional } from './stable.ts';
import { draftFiles, useDraft } from './use-draft-store.ts';
import { failureWords } from './AnswerPanel.tsx';
import { AskBar, GroupCard } from './QuestionCard.tsx';
import { QuotaButton, QuotaLayer } from './QuotaButton.tsx';
import { OverviewCard, Overviews } from './OverviewCard.tsx';
import { RecapCard, Recaps } from './RecapCard.tsx';
import { type CommandItem, CommandMenu, type RecapSending, RecapStart } from './RecapStart.tsx';
import { ToolName, useDebug } from './DebugCalls.tsx';
import { useParams } from 'react-router';
import { captureFeedback } from '@/app/FeedbackButton.tsx';
import { useFeedback } from '@/components/Feedback.tsx';
import { TitleMenu } from './TitleMenu.tsx';
import { useScrollAnchor } from './use-scroll-anchor.ts';
import { useComposerFiles, useComposition } from './composer-files.tsx';

// The middle column of the work page (ui/02-work.md「中间栏：Thread」): the head with the title menu,
// the Thread as blocks with the group cards where the Router asked, and the bottom: the Router's bar
// when it stopped or waits, the 「等你回答」 bar with the answer panel above it, the input, or the
// read-only line once ended. The phone also has a progress strip and a last-read marker. Both report how
// far the user has read (use-thread-read.ts), each on its own terms.

/** A question card, its source reply, or any entry (a Recap's source). A new token allows repeated visits. */
export type QuestionJump = { token: number } & ({ n: number } | { reply: number } | { entry: number });

const NO_GAPS: readonly number[] = [];
const NO_WORKERS: readonly WorkerView[] = [];

/** The blocks that have a card, by number, with its state. */
function cardsOf(each: readonly { n: number; state: RecapState | null }[]): ReadonlyMap<number, RecapState> {
  return new Map(each.flatMap(({ n, state }) => (state ? [[n, state] as const] : [])));
}

/** Where an entry is drawn: its own place, the line holding it, else what comes next after it. */
function entryPlace(root: HTMLElement, seq: number): HTMLElement | null {
  const own =
    root.querySelector<HTMLElement>(`.th-entry[data-anchor="${seq}"]`) ??
    root.querySelector<HTMLElement>(`[data-anchor="${seq}"],[data-holds~="${seq}"]`);
  if (own) return own;
  const after = [...root.querySelectorAll<HTMLElement>('[data-anchor]')].filter((node) => +node.dataset.anchor! > seq);
  return after.reduce<HTMLElement | null>(
    (first, node) => (first && +first.dataset.anchor! <= +node.dataset.anchor! ? first : node),
    null,
  );
}

/** What of the Thread is not drawn: still being read, failed, or there to be asked for. */
export interface ThreadReading {
  /** Nothing of the Thread is here yet though it has entries. */
  pending?: boolean;
  /** Why it could not be read; with `onRetry`. */
  error?: string | null;
  onRetry?: () => void;
  hasOlder?: boolean;
  onOlder?: () => void;
  /** Seqs after which a stretch is not loaded. */
  gaps?: readonly number[];
  onGap?: (after: number) => void;
  /** Only history is loaded and the Thread went on. */
  hasNewer?: boolean;
  onNewer?: () => void;
  /** Reads an entry cut short in full. */
  onFull?: (seq: number) => void;
  /** Reads the stretch holding entry `seq`: a group card gone to that is not loaded. */
  onAt?: (seq: number) => void;
  /** The block the user came for: scrolled to once. */
  focusBlock?: number | null;
  /** Changes when the user comes for the same block again. */
  focusToken?: string;
  /** What the user came for was handled before they came: what became of it. */
  handled?: { words: string; onClose: () => void };
  /** The first seq in view, 0 when nothing is. */
  onView?: (seq: number) => void;
}

interface Props extends CoordinatorActions {
  routerInput: RefObject<HTMLTextAreaElement | null>;
  mobile?: MobileWork;
  /** The calls are drawn as one line each time, for every Coordinator in this browser (ViewSettings.tsx). */
  folded?: boolean;
  /** The head's button; without it, or on the phone, the head has none. */
  onFolded?: (folded: boolean) => void;
  work: CoordinatorWork;
  /** Opens a Worker's session: the one numbered `session` when given, else the one it reads by default. */
  onWorker: (name: string, session?: number) => void;
  /** Where what the user writes to the Router is held, and its key there: the input reads it itself (useDraft). */
  drafts: DraftStore;
  draftKey: string;
  onDraft: (text: string) => void;
  /** An input method began picking characters in the input (DraftStore.compose); call what it returns when done. */
  onCompose: () => () => void;
  onSend: () => void;
  /** Sends a command (`/recap`, `/overview`) past the draft; without it none can be asked. */
  onCommand?: RecapSending['send'];
  /** Takes the reader to an entry of the Thread. */
  onEntry?: (seq: number) => void;
  readEntry?: (seq: number) => Promise<ThreadEntry>;
  /** The Worker the last words from the input went straight to, said under it. */
  sentTo?: string | null;
  /** Files can go with the words, added by paste, drop or the picker; without it the input takes words only. */
  attachments?: boolean;
  /** Where the files of the user's words are read; without it their tiles do not open. */
  files?: MessageFileLinks;
  reading?: ThreadReading;
  commandError?: string | null;
  now: Date;
  jump?: QuestionJump | null;
  /** Takes the user to the card of the group Question `n` is in. */
  onCard: (n: number) => void;
  /** Opens the answer panel; without it nothing can be answered. */
  onGroup?: (group: QuestionGroup) => void;
  /** The answer panel, when it stands in this column. */
  panel?: ReactNode;
  /** A line under the head (设置向导's on its first Coordinator); `menu` opens the title menu. */
  strip?: (menu: () => void) => ReactNode;
  /** Submissions that failed and have no panel to say so. */
  failures?: readonly AnswerFailure[];
}

export function ThreadColumn({
  routerInput,
  mobile,
  folded = false,
  onFolded,
  work,
  onWorker,
  drafts,
  draftKey,
  onDraft,
  onCompose,
  onSend,
  onCommand,
  onEntry,
  readEntry,
  sentTo = null,
  attachments,
  files,
  reading = {},
  commandError = null,
  now,
  jump = null,
  onCard,
  onGroup,
  panel = null,
  strip,
  failures = [],
  onRename,
  onEnd,
  onReopen,
  onRetry,
  routerPending,
  threshold,
  onReloadPreference,
  onSwitchRouterModel,
  onSwitchRouter,
}: Props) {
  const { title, life, router, entries, blocks, workers: live } = work;
  // What the blocks are handed stays the same object while its content does, so that a block that did not
  // change is skipped (stable.ts): the Workers by their names (their states are read live), the rest kept.
  const workers = useNamedWorkers(live);
  const questions = useKept(work.questions);
  const ended = life.state === 'ended';
  const gaps = useKept(reading.gaps ?? NO_GAPS);
  const progress = ended || reading.hasNewer ? NO_WORKERS : live;
  const view = useMemo(
    () => threadView(entries, blocks, { workers: progress, gaps }),
    [entries, blocks, progress, gaps],
  );
  const retried = useMemo(() => retriedStops(entries, blocks, router), [entries, blocks, router]);
  const atEnd = reading.hasNewer !== true;
  const switchPending = useMemo(
    () => pendingSwitchRequest(entries, { switchRequested: router.switchRequested, open: !ended, atEnd }),
    [entries, router.switchRequested, ended, atEnd],
  );
  const queued = view.find((item) => item.kind === 'queued');
  // The overview counts everything pending; the page may hold only part of it.
  const waiting = Math.max(router.pending?.count ?? 0, queued?.kind === 'queued' ? queued.entries.length : 0);
  const items = useKept(useMemo(() => withGaps(view, gaps), [view, gaps]));
  // The faint marks of the day and of an hour gone by, from what is read so far; the times write 「今天」 by `today`.
  const marks = useMemo(() => timeMarks(items), [items]);
  const today = useToday(now);
  const headline = workHeadline(life, router, waiting);
  const notice = ended ? null : routerNotice(router);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The session pane's follower, for the window's size and growth too; the Thread keeps its own
  // rules: at the end means within 24 px, and the user's own message does not pull a reader down.
  // A reader who only has history keeps their place: nothing there is the end to follow.
  const historyOnly = reading.hasNewer === true;
  const followPx = historyOnly ? -1 : 24;
  // Only the open tray's own group can take a reader back to the submitted answer.
  // A late receipt for another group must leave the current reading position alone.
  const last = entries.at(-1);
  const answering = mobile?.layer === 'answer' && questions.find((q) => q.n === mobile.q);
  const receipt =
    !!answering &&
    last?.kind === 'user.answer' &&
    questions.some((q) => q.askedEntry === answering.askedEntry && last.links.includes('Q' + q.n));
  const follow = useFollowEnd(scroll, content, {
    loaded: entries.length > 0,
    lastId: entries.at(-1)?.seq,
    ownLast: receipt,
    followPx,
  });
  useEffect(() => {
    if (historyOnly) follow.hold();
  }, [historyOnly, follow]);
  // A Recap or an Overview asked for from here is what the user wants to see next, wherever they were reading.
  // Their other words, and one asked for elsewhere, leave them where they are. The Server says which is which.
  const [saidAfter, setSaidAfter] = useState<number | null>(null);
  const said = () => setSaidAfter(last?.seq ?? 0);
  const recapSaid =
    saidAfter === null
      ? undefined
      : entries.find(
          (entry) =>
            entry.seq > saidAfter && entry.kind === 'user.message' && (entry.content.recap || entry.content.overview),
        )?.seq;
  useLayoutEffect(() => {
    if (recapSaid !== undefined) follow.end();
  }, [recapSaid, follow]);
  const { opened, pressed, toggle } = useCallFolds(folded);
  // Drawn anew: by what arrived, by a fold opened or closed, or in the other layout (phone or desktop, the
  // same column, its lines wrapped anew). The marker first, then the reader's place.
  const phone = !!mobile;
  const drawn = useMemo(() => ({ entries, opened, folded, phone }), [entries, opened, folded, phone]);
  useLastReadMark(scroll, mobile?.boundary, drawn);
  const { pin, moved } = useScrollAnchor(
    scroll,
    drawn,
    follow.following,
    followPx,
    (key) => reading.onView?.(Number(key ?? 0)),
    folded,
  );
  const pinned = useStable(pin);
  const foldToggle = useCallback(
    (seqs: readonly number[], line: HTMLElement) => {
      pinned(line);
      toggle(seqs);
    },
    [pinned, toggle],
  );
  const folds = useMemo(
    () => ({ folded, opened, toggle: foldToggle, settle: follow.settle }),
    [folded, opened, foldToggle, follow.settle],
  );
  // Opened at the end, the rows grow below the line pressed: the follower must not pull them up to the end.
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    follow.settle();
  }, [opened, pressed, follow]);
  // The page took the reader somewhere: the follower and the anchor know before the scroll is told. Away from the
  // end the follower lets go at once, before anything new arrives. Close to the end the reader is left at it,
  // where what comes is still followed; no scroll may say so afterwards.
  const arrived = useCallback(() => {
    const element = scroll.current;
    if (!element) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight > followPx) follow.hold();
    moved();
  }, [follow, followPx, moved]);
  // 「回到最新」 (02-work.md「跟随」): more than half a screen from the end it shows; anything not the user's own
  // arriving while they are away from the end turns it into 「有新内容」. Away from the end is kept from the seq
  // that was last when they left it.
  const [away, setAway] = useState<{ far: boolean; from: number | null }>({ far: false, from: null });
  const lastSeq = useRef(0);
  useLayoutEffect(() => {
    lastSeq.current = last?.seq ?? 0;
  }, [last]);
  const measureAway = useCallback(() => {
    const element = scroll.current;
    if (!element) return;
    const below = element.scrollHeight - element.scrollTop - element.clientHeight;
    const far = below > element.clientHeight / 2;
    setAway((held) => {
      const from = below <= 24 ? null : (held.from ?? lastSeq.current);
      return held.far === far && held.from === from ? held : { far, from };
    });
  }, []);
  useEffect(() => {
    const element = scroll.current;
    element?.addEventListener('scroll', measureAway, { passive: true });
    return () => element?.removeEventListener('scroll', measureAway);
  }, [measureAway]);
  useLayoutEffect(() => measureAway(), [entries, measureAway]);
  const news = historyOnly || (away.from !== null && newBelow(entries, away.from));
  const showLatest = historyOnly || away.far || (news && away.from !== null);
  // Reading the latest from history, the reader goes to its end once it is in.
  const latestAsked = useRef(false);
  const toLatest = () => {
    if (!historyOnly) {
      follow.end();
      return measureAway();
    }
    latestAsked.current = true;
    reading.onNewer?.();
  };
  useLayoutEffect(() => {
    if (historyOnly || !latestAsked.current) return;
    latestAsked.current = false;
    follow.end();
    // The measure above ran before this scroll; its scroll event comes a frame later.
    measureAway();
  }, [historyOnly, follow, measureAway]);
  // One of the two reports reading: the phone's while it has `mobile`, else the desktop's when given a mark.
  useMobileReading(scroll, mobile, entries, arrived);
  useDesktopReading(scroll, mobile ? undefined : work.readMark, entries);
  useLayoutEffect(() => {
    // The scroll anchor has now restored the old position.
    if (receipt && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [receipt]);
  // Where the user came for (a block, a group card) is gone to once, in layout effects declared after
  // the follower's: a page drawn from the cache has it as it mounts, and the follower takes the end then.
  // Effects can also run again on the same instance (StrictMode's second pass in development, a Suspense
  // boundary showing again), the follower's among them: the marks of having gone are dropped with them,
  // so that the view is taken there again after the follower.
  const focused = useRef<string | null>(null);
  const sought = useRef(0);
  const reached = useRef(0);
  useLayoutEffect(
    () => () => {
      focused.current = null;
      reached.current = 0;
    },
    [],
  );
  const focusBlock = reading.focusBlock ?? null;
  const focusAsked = focusBlock + ' ' + (reading.focusToken ?? '');
  useLayoutEffect(() => {
    if (focusBlock === null || focused.current === focusAsked) return;
    const block = scroll.current?.querySelector(`[data-block="${focusBlock}"]`);
    if (!block) return;
    focused.current = focusAsked;
    block.scrollIntoView({ block: 'nearest' });
    arrived();
  }, [focusBlock, focusAsked, entries, arrived]);
  // Read the stretch containing the card or reply if need be, then put it in view and focus it.
  const target =
    jump &&
    ('entry' in jump ? jump.entry : 'reply' in jump ? jump.reply : questions.find((q) => q.n === jump.n)?.askedEntry);
  const held = target && entries.find((entry) => entry.seq === target);
  const onAt = reading.onAt;
  useLayoutEffect(() => {
    if (!jump || !target) return;
    if (!held) {
      // Once for each time the user asked, and only after the Thread's first page is in.
      if (entries.length > 0 && sought.current !== jump.token) {
        sought.current = jump.token;
        onAt?.(target);
      }
      return;
    }
    const element = scroll.current;
    const card =
      element &&
      ('entry' in jump
        ? entryPlace(element, target)
        : element.querySelector<HTMLElement>(
            'reply' in jump ? `.th-entry[data-anchor="${target}"]` : `[data-group="${target}"]`,
          ));
    if (!element || !card || reached.current === jump.token) return;
    reached.current = jump.token;
    if (!('n' in jump)) {
      card.tabIndex = -1;
      if (held.truncated) reading.onFull?.(target);
    }
    // The column alone scrolls: scrollIntoView would also move a narrow window sideways.
    element.scrollTop += card.getBoundingClientRect().top - element.getBoundingClientRect().top - 24;
    arrived();
    card.dataset.lit = '';
    card.addEventListener('blur', () => delete card.dataset.lit, { once: true });
    card.focus({ preventScroll: true });
  }, [jump, target, held, entries, arrived, onAt]);
  // A card opened at the end grows below what was pressed: the follower must not pull it up to the end.
  const [toggled, setToggled] = useState(0);
  useLayoutEffect(() => {
    if (toggled) follow.settle();
  }, [toggled, follow]);
  const [desktopMenu, setMenu] = useState(false);
  const feedback = useFeedback();
  const debug = !!useDebug();
  const { coordinatorId } = useParams();
  const dismissFeedback = useRef<(() => void) | undefined>(undefined);
  const readFeedback = useStable(() => captureFeedback(undefined, { life, router, workers: live }));
  useLayoutEffect(
    () => () => {
      dismissFeedback.current?.();
      dismissFeedback.current = undefined;
    },
    [coordinatorId, debug],
  );
  const menu = mobile ? mobile.layer === 'menu' : desktopMenu;
  const start = useRef(0);
  const groups = useMemo(() => questionGroups(questions), [questions]);
  const card = useStable(onCard);
  const group = useStableOptional(onGroup);
  const asked = useMemo<Asked>(
    () => ({ questions, groups, onCard: card, onGroup: group }),
    [questions, groups, card, group],
  );
  const { states, overviewStates } = useMemo(() => {
    const seen = items.flatMap((item) => {
      if (item.kind !== 'block') return [];
      const halted = item.processing && !item.reply && blockHalt(life, router) !== null;
      return [{ item, seen: { halted, gaps } }];
    });
    return {
      states: seen.map(({ item, seen }) => ({ n: item.n, state: recapState(item, seen) })),
      overviewStates: seen.map(({ item, seen }) => ({
        n: item.n,
        state: cardState(item.overview, item, seen, overviewReturned(item.overview)),
      })),
    };
  }, [items, life, router, gaps]);
  const recapCards = useMemo(() => cardsOf(states), [states]);
  const overviewCards = useMemo(() => cardsOf(overviewStates), [overviewStates]);
  // Asked again already and waiting: not a third time.
  const queuedFor = (key: 'recap' | 'overview') =>
    queued?.kind === 'queued' && queued.entries.some((entry) => key in entry.content);
  const again = queuedFor('recap');
  const askCommand: typeof onCommand =
    onCommand &&
    ((text, open) => {
      said();
      return onCommand(text, open);
    });
  // An Overview pressed for and not yet in the Thread, waiting, or being written: not another.
  const [askingOverview, setAskingOverview] = useState(false);
  const overviewBusy =
    askingOverview || queuedFor('overview') || overviewStates.some(({ state }) => state === 'writing');
  const askOverview =
    askCommand && !ended
      ? () => {
          if (overviewBusy) return;
          setAskingOverview(true);
          void askCommand('/overview').finally(() => setAskingOverview(false));
        }
      : undefined;
  const worker = useStable(onWorker);
  const mention = useStable((name: string) => {
    const input = routerInput.current;
    if (!input) return;
    const text = mentionWorker(input.value, name, live);
    if (text !== input.value) onDraft(text);
    requestAnimationFrame(() => {
      if (input !== routerInput.current) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  });
  const toEntry = useStableOptional(onEntry);
  // 「我的消息」: the rail and the list read one list. On the phone a pick waits for the layer to close: the
  // Thread is inert under it.
  const mineList = useMemo(() => myMessages(entries, questions), [entries, questions]);
  const [mineOpen, setMineOpen] = useState(false);
  const [mineMarked, setMineMarked] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const mineLayer = mobile?.layer === 'mine';
  useEffect(() => {
    if (picking === null || mineLayer) return;
    setPicking(null);
    toEntry?.(picking);
  }, [picking, mineLayer, toEntry]);
  const pickMine = useStable((seq: number) => toEntry?.(seq));
  const openMine = useStable(() => setMineOpen(true));
  const mine: MineReading = {
    list: mineList,
    older: !!reading.hasOlder,
    onOlder: reading.onOlder,
    onPick: pickMine,
    onMark: setMineMarked,
  };
  const read = useStableOptional(readEntry);
  const ask = useStableOptional(askCommand);
  const askNow = useStableOptional(askOverview);
  const onToggled = useCallback(() => setToggled((times) => times + 1), []);
  const recapLatest = latestRecap(states, {
    beyond: historyOnly && (work.recap?.previous?.seq ?? 0) > (last?.seq ?? 0),
  });
  const recapAgain = ended || again ? undefined : ask;
  const recaps = useMemo(
    () => ({
      cards: recapCards,
      latest: recapLatest,
      now,
      entries,
      workers,
      onWorker: worker,
      read,
      onEntry: toEntry,
      onAgain: recapAgain,
      onToggled,
    }),
    [recapCards, recapLatest, now, entries, workers, worker, read, toEntry, recapAgain, onToggled],
  );
  const overviewLatest = latestRecap(overviewStates, {
    beyond: historyOnly && (work.overviewCard?.previous?.seq ?? 0) > (last?.seq ?? 0),
  });
  const { tasks, flags } = work;
  const overviewNow = useMemo(() => ({ tasks, questions, flags }), [tasks, questions, flags]);
  const overviewAgain = ended || queuedFor('overview') ? undefined : ask;
  const overviews = useMemo(
    () => ({
      cards: overviewCards,
      latest: overviewLatest,
      now: overviewNow,
      onAsk: askNow,
      busy: overviewBusy,
      onAgain: overviewAgain,
    }),
    [overviewCards, overviewLatest, overviewNow, askNow, overviewBusy, overviewAgain],
  );
  const gap = useStableOptional(reading.onGap);
  const full = useStableOptional(reading.onFull);
  // Before the first session there is no switch flag. Only the latest choice still applies.
  const firstModel = router.sessions.length
    ? null
    : pendingSwitchRequest(entries, { switchRequested: true, open: !ended, atEnd });
  const piece = (item: DrawnPiece) => {
    // Only a block still being worked on, and what waits for the Router, say how the Router is.
    const routed = (item.kind === 'block' && item.processing && !item.reply) || item.kind === 'queued';
    return (
      <ThreadPiece
        key={itemKey(item)}
        item={item}
        folded={folded}
        ended={ended}
        life={routed ? life : undefined}
        router={routed ? router : undefined}
        retried={item.kind === 'between' && retried.has(item.entry.seq)}
        switchPending={
          item.kind === 'between' && (firstModel === item.entry.seq ? 'first' : switchPending === item.entry.seq)
        }
        recap={item.kind === 'block' ? recapCards.get(item.n) : undefined}
        overview={item.kind === 'block' ? overviewCards.get(item.n) : undefined}
        workers={workers}
        onWorker={worker}
        onGap={gap}
        onFull={full}
        asked={asked}
      />
    );
  };
  return (
    <FileLinks.Provider value={files}>
      <ThreadToday.Provider value={today}>
        <main
          className="col center"
          aria-label="Thread"
          inert={!!mobile?.layer && !['menu', 'quota', 'answer', 'commands'].includes(mobile.layer)}
        >
          <header
            className="head"
            onTouchStart={(event) => {
              start.current = event.touches[0]!.clientY;
            }}
            onTouchEnd={(event) => {
              if (mobile && event.changedTouches[0]!.clientY - start.current > 54) mobile.open('global');
            }}
          >
            {mobile && (
              <button type="button" className="mob-icon" aria-label="回待办首页" onClick={mobile.home}>
                <ChevronLeft size={22} />
              </button>
            )}
            <button
              type="button"
              className={`title-btn${title ? '' : ' untitled'}${menu ? ' on' : ''}`}
              aria-haspopup="dialog"
              aria-expanded={menu}
              onClick={() => (mobile ? mobile.open('menu') : setMenu(!menu))}
            >
              <span>{title ?? '新的 Coordinator'}</span>
              <Ic name="down" />
            </button>
            {headline && !mobile ? (
              <HoverTip tip={headline.text} named>
                <span className={`rstate${headline.tone === 'error' ? ' err' : ''}`} role="status">
                  <span className={`si si-${headlineIcon(life, router, headline)}`} aria-hidden="true" />
                  <span className="w">{headline.text}</span>
                </span>
              </HoverTip>
            ) : null}
            <span className="grow" />
            {!mobile && (work.quota || onFolded) ? (
              <div className="head-r">
                {work.quota && <QuotaButton quota={work.quota} now={now} />}
                {onFolded && <FoldButton folded={folded} onFolded={onFolded} />}
              </div>
            ) : null}
            {mobile && work.quota && <QuotaButton quota={work.quota} now={now} mobile={mobile} />}
            {mobile && (
              <button type="button" className="mob-icon" aria-label="查看全局" onClick={() => mobile.open('global')}>
                <PanelsTopLeft size={20} />
              </button>
            )}
          </header>
          {menu ? (
            <TitleMenu
              work={work}
              onFeedback={() => {
                dismissFeedback.current = feedback(readFeedback);
              }}
              routerBusy={router.state === 'processing' || waiting > 0}
              onClose={() => (mobile ? mobile.close() : setMenu(false))}
              onMine={mobile ? () => mobile.open('mine', undefined, true) : undefined}
              onRename={onRename}
              onEnd={onEnd}
              onReopen={onReopen}
              onReloadPreference={onReloadPreference}
              onSwitchRouterModel={onSwitchRouterModel}
              onSwitchRouter={onSwitchRouter}
              routerPending={routerPending}
              threshold={threshold}
            />
          ) : null}
          {strip?.(() => (mobile ? mobile.open('menu') : setMenu(true)))}
          {mobile?.layer === 'quota' && work.quota && (
            <QuotaLayer quota={work.quota} now={now} onClose={mobile.close} />
          )}
          {mobile && mineLayer ? (
            <MineSheet
              {...mine}
              onMark={undefined}
              onPick={(seq) => {
                setPicking(seq);
                mobile.close();
              }}
              onClose={mobile.close}
            />
          ) : null}
          <ReminderBar reminders={work.reminders ?? []} now={now} ended={ended} />
          {mobile && <Progress mobile={mobile} work={work} scroll={scroll} />}
          <div className="th-view">
            <div className="scroll th-scroll" ref={scroll}>
              <div className="th" ref={content}>
                {reading.error ? (
                  <div className="th-more" role="alert">
                    <span className="red">{reading.error}</span>
                    {reading.onRetry ? (
                      <button type="button" className="lnk" onClick={reading.onRetry}>
                        再读一次
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {reading.hasOlder ? (
                  <div className="th-more">
                    <button type="button" className="lnk" onClick={reading.onOlder}>
                      更早的
                    </button>
                  </div>
                ) : null}
                {reading.pending ? (
                  <p className="empty" role="status">
                    正在读 Thread
                  </p>
                ) : items.length === 0 ? (
                  <div className="th-empty">
                    <p className="h">对 Coordinator 说要做的事</p>
                    <p className="p">它把事情拆成 Task，开 Worker 去做；要你定的会问你。你不在时它接着推进。</p>
                    <p className="meta">
                      {work.where.project} · {work.where.device} · {work.where.cwd}
                    </p>
                  </div>
                ) : (
                  <LiveWorkers.Provider value={live}>
                    <MentionWorker.Provider value={mobile || ended ? null : mention}>
                      <CallFolds.Provider value={folds}>
                        <Recaps.Provider value={recaps}>
                          <Overviews.Provider value={overviews}>
                            {(folded ? foldPieces(items) : items).flatMap((item) => {
                              // A folded line of calls takes the mark of its first piece.
                              const first = isFold(item) ? item.rows[0]! : item;
                              const mark = marks.get(first);
                              return [
                                mark ? <TimeMarkLine key={`m${itemKey(first)}`} mark={mark} /> : null,
                                isFold(item) ? (
                                  <div key={`f${item.seqs[0]}`} className="th-write th-calls">
                                    <FoldedCalls fold={item}>{item.rows.map(piece)}</FoldedCalls>
                                  </div>
                                ) : (
                                  piece(item)
                                ),
                              ];
                            })}
                          </Overviews.Provider>
                        </Recaps.Provider>
                      </CallFolds.Provider>
                    </MentionWorker.Provider>
                  </LiveWorkers.Provider>
                )}
                {/* Room under the last block, so that what the panel covers can be read above it. */}
                {panel ? <div className="apn-space" aria-hidden="true" /> : null}
              </div>
            </div>
            <ThreadTips root={scroll} />
            {mobile ? null : (
              <MessageRail
                scroll={scroll}
                list={mineList}
                older={!!reading.hasOlder}
                marked={mineMarked}
                onPick={pickMine}
                onOlder={openMine}
              />
            )}
            {showLatest ? (
              <button
                type="button"
                className={`latest${news ? ' news' : ''}`}
                aria-label={news ? '有新内容，读到最新' : '回到最新'}
                onClick={toLatest}
              >
                <ArrowDown size={mobile ? 18 : 15} aria-hidden />
                {news ? <span>有新内容</span> : null}
              </button>
            ) : null}
          </div>
          <div className="dock">
            <div className="dock-in">
              {reading.handled && (
                <div className="th-more" role="status">
                  {reading.handled.words}
                  <button type="button" className="lnk" onClick={reading.handled.onClose}>
                    关闭
                  </button>
                </div>
              )}
              {commandError ? (
                <p className="cmd-err" role="alert">
                  {commandError}
                </p>
              ) : null}
              {failures.map((failure) => (
                <p key={failure.group} className="cmd-err" role="alert">
                  {failureWords(failure, groups)}
                </p>
              ))}
              {!ended && router.session ? (
                <RouterAuthAlert
                  key={router.session.id}
                  sessionId={router.session.id}
                  provider={work.meta?.defaults.router.provider ?? 'subscription'}
                  source={router.authMismatch && router.session.choice?.agent === 'claude' ? router.authSource : null}
                />
              ) : null}
              {notice ? (
                <RouterBar
                  phone={!!mobile}
                  busy={routerPending}
                  notice={notice}
                  router={router}
                  onRetry={onRetry}
                  onSwitchRouter={onSwitchRouter}
                />
              ) : null}
              {/* The panel hangs above this line: right on top of the bar, over the Thread. */}
              {panel ? <div className="apn-anchor">{panel}</div> : null}
              {mobile ? (
                <MobileActions mobile={mobile} work={work} now={now} />
              ) : ended ? null : (
                <AskBar questions={questions} now={now} onOpen={onGroup} />
              )}
              {ended ? (
                <div className="endbar">
                  <span>已经 end，只能看</span>
                  {onReopen ? (
                    <button type="button" className="lnk" onClick={onReopen}>
                      Reopen
                    </button>
                  ) : null}
                  {mobile ? null : <MineButton {...mine} open={mineOpen} onOpenChange={setMineOpen} />}
                </div>
              ) : (
                <>
                  <Composer
                    field={routerInput}
                    mobile={mobile}
                    recap={work.recap?.last && askCommand ? { choices: work.recap, send: askCommand } : undefined}
                    overview={askOverview ? { busy: overviewBusy, ask: askOverview } : undefined}
                    entries={entries}
                    now={now}
                    empty={items.length === 0}
                    drafts={drafts}
                    draftKey={draftKey}
                    onDraft={onDraft}
                    onCompose={onCompose}
                    onSend={() => {
                      said();
                      onSend();
                    }}
                    attachments={attachments}
                    workers={live}
                    sentTo={sentTo}
                    mine={mobile ? undefined : { ...mine, open: mineOpen, onOpenChange: setMineOpen }}
                  />
                </>
              )}
            </div>
          </div>
        </main>
      </ThreadToday.Provider>
    </FileLinks.Provider>
  );
}

/** Folds or unfolds the calls everywhere in the Thread; the same choice as 「显示调用细节」 in the view settings. */
function FoldButton({ folded, onFolded }: { folded: boolean; onFolded: (folded: boolean) => void }) {
  const label = folded ? '展开调用细节' : '收起调用细节';
  return (
    <HoverTip tip={label} named>
      <button
        type="button"
        className={`ib link${folded ? ' on' : ''}`}
        aria-label={label}
        onClick={() => onFolded(!folded)}
      >
        <Ic name={folded ? 'unfold' : 'fold'} />
      </button>
    </HoverTip>
  );
}

/**
 * Under the head while the Router has reminders not due yet (D296): only to look at, the Router keeps them.
 * Ended, they stay (they wake the Router once it is reopened) and the bar says so.
 */
function ReminderBar({
  reminders,
  now,
  ended,
}: {
  reminders: NonNullable<CoordinatorWork['reminders']>;
  now: Date;
  ended: boolean;
}) {
  const [open, setOpen] = useState(false);
  const clipped = useClipped(open, reminders[0]);
  const bar = reminderBar(reminders, now, { open, ended, clipped: clipped.value });
  if (!bar) return null;
  return (
    <div className={`rmd${open ? ' open' : ''}`} role="group" aria-label="Coordinator 留的提醒">
      {bar.note ? <p className="rmd-note">{bar.note}</p> : null}
      {bar.rows.map((row, index) => (
        <div key={row.id} className="rmd-row">
          <Ic name="clock" />
          <span className="rmd-at">{row.at}</span>
          <span className="rmd-t" ref={index === 0 ? clipped.ref : undefined}>
            {row.text}
          </span>
          {index === 0 && bar.toggle ? (
            <button type="button" className="rmd-more" aria-expanded={open} onClick={() => setOpen(!open)}>
              {bar.toggle}
            </button>
          ) : (
            <span />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Whether the folded line of the soonest reminder is cut off where the page draws it (review B4),
 * measured again whenever its width changes. Open, the lines wrap and the last folded measure holds.
 */
function useClipped(open: boolean, first: { id: string; text: string } | undefined) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (open || !node) return;
    const measure = () => setValue(cutOff(node));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, first?.id, first?.text]);
  return { ref, value };
}

/** Some of the node's one line lies past its edge: its words are wider than its box. */
function cutOff(node: HTMLElement): boolean {
  if (node.scrollWidth > node.clientWidth) return true;
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getBoundingClientRect().width > node.getBoundingClientRect().width + 0.5;
}

function itemKey(item: DrawnPiece): string {
  if (item.kind === 'gap') return `g${item.after}`;
  if (item.kind === 'block') return `b${item.n}`;
  if (item.kind === 'between') return `e${item.entry.seq}`;
  if (item.kind === 'talk') return `t${item.entry.seq}`;
  if (item.kind === 'cancelled') return `c${item.entries[0]!.seq}`;
  return 'queued';
}

/** One dismissal per tab and Router session, only while the same mismatch persists. */
function RouterAuthAlert({
  sessionId,
  provider,
  source,
}: {
  sessionId: string;
  provider: string;
  source: string | null;
}) {
  const key = `vibench:router-auth:${sessionId}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (dismissed === null) return;
    try {
      if (dismissed === source) sessionStorage.setItem(key, dismissed);
      else sessionStorage.removeItem(key);
    } catch {
      // Storage refused: closing still works for this visit.
    }
    if (dismissed !== source) setDismissed(null);
  }, [key, dismissed, source]);

  if (!source || source === dismissed) return null;
  const { title, detail } = routerAuthWarning(provider, source);
  return (
    <div className="halt router-auth" role="alert">
      <span className="si si-error" aria-hidden="true" />
      <span className="halt-t">
        <span className="w">{title}</span>
        <span>{detail}</span>
      </span>
      <button
        type="button"
        className="ib link"
        aria-label="关闭 Coordinator 认证告警"
        onClick={() => setDismissed(source)}
      >
        <X size={17} />
      </button>
    </div>
  );
}

/**
 * Above the input while the Router stopped or waits: why, and what to do about it: another try, and once
 * the program gave up, another try on a new session.
 */
function RouterBar({
  phone,
  busy,
  notice,
  router,
  onRetry,
  onSwitchRouter,
}: {
  notice: RouterNotice;
  busy?: boolean;
  phone: boolean;
  /** The Router as the page has it: a held switch's words show only while that request stands (heldSwitchWords). */
  router: CoordinatorWork['router'];
  onRetry?: () => void | Promise<unknown>;
  onSwitchRouter?: () => Promise<RouterSwitchAnswer>;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const [held, setHeld] = useState<HeldSwitch | null>(null);
  const heldWords = heldSwitchWords(held, router);
  // The mutation's busy prop arrives on the next render. Claim the click synchronously.
  const pending = useRef(false);
  const start = async (run: () => void | Promise<unknown>) => {
    if (busy || pending.current) return;
    pending.current = true;
    try {
      await run();
    } finally {
      pending.current = false;
    }
  };
  const switchRetry = () => {
    setFailure(null);
    setHeld(null);
    return onSwitchRouter?.().then(
      (answer) => {
        setHeld(heldSwitch(answer));
      },
      (error: unknown) => setFailure(commandFailure('switch', error)),
    );
  };
  return (
    <>
      {failure ? (
        <p className="cmd-err" role="alert">
          {failure}
        </p>
      ) : null}
      {heldWords ? (
        <p className="cmd-err" role="alert">
          {heldWords}
        </p>
      ) : null}
      <div className={`halt${notice.tone === 'error' ? '' : ' plain'}`} role="status" aria-label="Coordinator 的状态">
        <span className={`si si-${notice.tone === 'error' ? 'error' : 'waiting_system'}`} aria-hidden="true" />
        <HoverTip tip={`${notice.title}：${notice.detail}`} named>
          <span className="halt-t">
            <span className="w">{notice.title}</span>
            <span>{notice.detail}</span>
          </span>
        </HoverTip>
        {notice.retry && onRetry && (!phone || (notice.tone === 'error' && !notice.switchRetry)) ? (
          <button type="button" className="halt-b" disabled={busy} onClick={() => void start(onRetry)}>
            {notice.retry}
          </button>
        ) : null}
        {notice.switchRetry && onSwitchRouter ? (
          <button type="button" className="halt-b" disabled={busy} onClick={() => void start(switchRetry)}>
            换一条会话再试
          </button>
        ) : null}
      </div>
    </>
  );
}

/** What a piece of the Thread needs of the Questions. */
interface Asked {
  questions: readonly CoordinatorQuestion[];
  groups: readonly QuestionGroup[];
  onCard: (n: number) => void;
  onGroup?: (group: QuestionGroup) => void;
}

/**
 * One piece of the Thread: a block, a record between blocks, a talk, what waits. Skipped while its props are
 * the same, so each of them is: what it draws kept as it was (useKept), callbacks stable (useStable), the
 * Workers by their names, and the Router's state only for the piece that shows it (apps/web/AGENTS.md).
 */
const ThreadPiece = memo(function ThreadPiece({
  item,
  folded,
  ended,
  life,
  router,
  retried,
  switchPending,
  recap,
  overview,
  workers,
  onWorker,
  onGap,
  onFull,
  asked,
}: {
  asked: Asked;
  item: DrawnPiece;
  /** The calls are drawn as one line each time (CallFolds' `folded`). */
  folded: boolean;
  ended: boolean;
  /** Given to a block still being worked on and to what waits, which say how the Router is; not to the others. */
  life?: CoordinatorLife;
  router?: CoordinatorDetail['router'];
  /** A stop of the Router's the Server already retried by itself. */
  retried: boolean;
  /** The switch_requested record that still waits for the next batch (pendingSwitchRequest). */
  switchPending: boolean | 'first';
  /** The state of a block's Recap card and of its Overview card. */
  recap?: RecapState;
  overview?: RecapState;
  workers: readonly WorkerView[];
  onWorker: (name: string, session?: number) => void;
  onGap?: (after: number) => void;
  onFull?: (seq: number) => void;
}) {
  redrawn('ThreadPiece', itemKey(item));
  if (item.kind === 'gap') return <GapRow gap={item} onGap={onGap} />;
  const input = (entry: ThreadEntry) => <Input entry={entry} workers={workers} onWorker={onWorker} asked={asked} />;
  const row = (each: ThreadInput | ThreadCancelled | ThreadGap | ThreadRestart) => {
    if ('seq' in each)
      return (
        <Entry key={each.seq} entry={each} onFull={onFull}>
          {input(each)}
        </Entry>
      );
    if (each.kind === 'gap') return <GapRow key={itemKey(each)} gap={each} onGap={onGap} />;
    if (each.kind === 'restart')
      return (
        <RestartRow key={`r${each.entries[0]!.seq}`} entries={each.entries} workers={workers} onWorker={onWorker} />
      );
    return (
      <CancelledLine key={itemKey(each)} entries={each.entries} place="thread" time={<When at={each.entries[0]!.at} />}>
        {input}
      </CancelledLine>
    );
  };
  if (item.kind === 'cancelled') return row(item);
  if (item.kind === 'talk')
    return (
      <p className="th-sys" data-anchor={item.entry.seq}>
        <Ic name="send" />
        <span>
          <NamedWords text={talkWords(item.worker)} workers={workers} onWorker={onWorker} />
          <button
            type="button"
            className="lnk th-talk"
            onClick={() => onWorker(item.worker, item.session ?? undefined)}
          >
            看这段对话
          </button>
          <TalkHeld entry={item.entry} />
          <CancelButton entry={item.entry} place="thread" />
        </span>
        <When at={item.entry.at} />
      </p>
    );
  // Words that were dropped (their files never reached the device) stand where they were said, as said.
  if (item.kind === 'between' && (item.entry.kind === 'user.message' || item.entry.kind === 'worker.message'))
    return (
      <Entry entry={item.entry} onFull={onFull}>
        <Input entry={item.entry} workers={workers} onWorker={onWorker} asked={asked} />
      </Entry>
    );
  if (item.kind === 'between')
    return asksQuestion(item.entry) ? (
      <div data-anchor={item.entry.seq}>
        <ToolName entry={item.entry} />
        <AskedAt entry={item.entry} workers={workers} onWorker={onWorker} asked={asked} ended={ended} />
      </div>
    ) : (
      <BetweenRow
        entry={item.entry}
        workers={workers}
        onWorker={onWorker}
        inProgress={item.inProgress}
        retried={retried}
        switchPending={switchPending}
      />
    );
  if (item.kind === 'queued')
    return (
      <section className="th-batch" aria-label="排着">
        <span className="th-cap">{queuedCaption(life!, router!, countWords(item.entries))}</span>
        {item.rows.map(row)}
      </section>
    );
  const halt = item.processing && !item.reply ? blockHalt(life!, router!) : null;
  // The card says it is being worked on.
  const live = item.processing && !item.reply && !halt && recap !== 'writing' && overview !== 'writing';
  const action = (row: ActionRow) => (
    <div
      key={actionKey(row)}
      data-anchor={actionKey(row)}
      data-holds={row.kind === 'tools' ? row.entries.map((entry) => entry.seq).join(' ') : undefined}
      data-call={row.kind === 'question' ? undefined : ''}
    >
      {row.kind !== 'tools' && <ToolName entry={row.entry} />}
      <Action row={row} workers={workers} onWorker={onWorker} asked={asked} ended={ended} />
    </div>
  );
  return (
    <article className="th-turn" aria-label={`第 ${item.n} 块`} data-block={item.n}>
      <div className="th-batch">
        {item.caption ? <span className="th-cap">{item.caption}</span> : null}
        {item.rows.map(row)}
      </div>
      {item.cardCalls?.map((c) => (
        <ToolName key={c.seq} entry={c} />
      ))}
      {item.recap ? <RecapCard n={item.n} recap={item.recap} /> : null}
      {item.overview ? <OverviewCard n={item.n} card={item.overview} /> : null}
      {item.actions.length > 0 || halt || live ? (
        <div className="th-acts">
          {(folded ? foldActions(item.actions) : item.actions).map((row) =>
            isFold(row) ? (
              <FoldedCalls key={`f${row.seqs[0]}`} fold={row}>
                {row.rows.map(action)}
              </FoldedCalls>
            ) : (
              action(row)
            ),
          )}
          {halt ? (
            <div className={`th-row${halt.tone === 'error' ? ' err' : ''}`} role="status">
              <Ic name={halt.tone === 'error' ? 'alert' : 'stop'} />
              <span className="bd">
                <span className="ln">
                  <span className="t">{halt.text}</span>
                </span>
              </span>
            </div>
          ) : live ? (
            <div className="th-row th-live" role="status">
              <span className="dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>处理中</span>
            </div>
          ) : null}
        </div>
      ) : null}
      {item.reply?.kind === 'router.turn_end' ? (
        <Entry entry={item.reply} onFull={onFull}>
          <div className="reply-wrap">
            <div className="reply">
              <Rich text={item.reply.content.reply} workers={workers} onWorker={onWorker} />
            </div>
            {/* In the space under the block: it takes no height. Only the whole reply is copied. */}
            <div className="rfoot">
              <When at={item.reply.at} />
              {item.reply.truncated ? null : <CopyReply text={item.reply.content.reply} />}
            </div>
          </div>
        </Entry>
      ) : null}
    </article>
  );
});

/** Where the Router asked: the group's card. */
function AskedAt({
  entry,
  workers,
  onWorker,
  asked,
  ended,
}: {
  entry: ThreadEntry;
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
  asked: Asked;
  ended: boolean;
}) {
  const group = asked.groups.find((each) => each.askedEntry === entry.seq);
  // The Thread can be a read ahead of the overview that has the Questions: the call, until then.
  return group ? (
    <GroupCard group={group} ended={ended} workers={workers} onWorker={onWorker} onOpen={asked.onGroup} />
  ) : (
    <div className="th-row tool">
      <Ic name="tool" />
      <span className="bd">
        <span className="ln">
          <span className="t">{askLabel(entry.links)}</span>
        </span>
      </span>
      <span className="end">
        <When at={entry.at} />
      </span>
    </div>
  );
}

/** Where a stretch of the Thread is not loaded: the one way to read it. */
function GapRow({ gap, onGap }: { gap: ThreadGap; onGap?: (after: number) => void }) {
  return (
    <div className="th-more">
      <span>中间有一段没读</span>
      <button type="button" className="lnk" onClick={() => onGap?.(gap.after)}>
        读出来
      </button>
    </div>
  );
}

function actionKey(row: ActionRow): number {
  return row.kind === 'tools' ? row.entries[0]!.seq : row.entry.seq;
}

/** One entry's place in the scroll (`data-anchor`), with the way to the rest of a text cut short. */
function Entry({
  entry,
  onFull,
  children,
}: {
  entry: ThreadInput;
  onFull?: (seq: number) => void;
  children: ReactNode;
}) {
  const { folded } = useContext(CallFolds);
  const writes = entry.writes?.map((write) => <CallRow key={write.seq} entry={write} />);
  const fold = folded && entry.writes ? foldWrites(entry.writes) : null;
  return (
    <>
      {writes && (
        <div className="th-acts th-work">{fold ? <FoldedCalls fold={fold}>{writes}</FoldedCalls> : writes}</div>
      )}
      <div className="th-entry" data-anchor={entry.seq}>
        {children}
        {entry.truncated && entry.kind !== 'user.message' ? (
          <button type="button" className="lnk" onClick={() => onFull?.(entry.seq)}>
            这条太长，只读了开头。显示全文
          </button>
        ) : null}
      </div>
    </>
  );
}

/** One entry of a batch: the user's words or answer, a Worker's reply, a system message. */
function Input({
  entry,
  workers,
  onWorker,
  asked,
}: {
  entry: ThreadEntry;
  workers: readonly WorkerView[];
  onWorker: (name: string, session?: number) => void;
  asked: Asked;
}) {
  if (entry.kind === 'user.answer') {
    const links = entry.links.filter((each) => !Number.isNaN(questionNumber(each)));
    return (
      <div className="ub-wrap">
        {/* As written: no marks are read into an answer. The time stands left of the bubble. */}
        <div className="ub-at">
          <When at={entry.at} />
          <div className="ub">
            {answerLines(entry.content, asked.questions, links).map((line) =>
              line.n === null ? (
                <Fragment key="one">{line.words}</Fragment>
              ) : (
                <div key={line.n} className="ub-line">
                  <span className="id">Q{line.n}</span>
                  {line.words}
                </div>
              ),
            )}
            {'answers' in entry.content && entry.content.note && (
              <div className="ub-line">
                <span className="id">整组补充</span>
                {entry.content.note}
              </div>
            )}
          </div>
        </div>
        {links.length > 0 ? (
          <button type="button" className="ub-note" onClick={() => asked.onCard(questionNumber(links[0]))}>
            回答 {answerRange(links)}
          </button>
        ) : null}
      </div>
    );
  }
  if (entry.kind === 'user.message') return <Said entry={entry} workers={workers} onWorker={onWorker} />;
  if (entry.kind === 'worker.message') {
    return (
      <div className="th-row worker-message">
        <Ic name="in" />
        <div className="bd">
          <div className="ln">
            <WorkerName
              className="who"
              name={entry.from}
              workers={workers}
              onWorker={(name) => onWorker(name, entry.session?.n)}
            />
            {entry.to && entry.to !== 'router' ? (
              <>
                <span>发给</span>
                <WorkerName
                  className="who"
                  name={entry.to}
                  workers={workers}
                  onWorker={(name) => onWorker(name, entry.inputSession?.n)}
                />
              </>
            ) : (
              <span>回合中发出，当时仍在工作</span>
            )}
          </div>
          <LongWords seq={entry.seq} text={entry.content.text} />
        </div>
        <When at={entry.at} />
      </div>
    );
  }
  if (entry.kind === 'worker.turn_end') {
    const git = entry.content.git;
    const task = entry.links.find((link) => /^T\d+$/.test(link));
    const submitted = entry.content.artifacts ?? [];
    const row = (
      <button type="button" className="th-row turn-end" onClick={() => onWorker(entry.from)}>
        <Ic name="in" />
        <span className="bd">
          <span className="ln">
            <WorkerName className="who" name={entry.from} workers={workers} />
            {task ? <span className="tid">{task}</span> : null}
            <span className="t ex">{excerpt(entry.content.reply)}</span>
          </span>
        </span>
        <span className="end">
          {git && (git.headChanged || git.dirty > 0) ? (
            <span className="git">
              <Ic name="branch" />
              {git.headChanged && git.branch ? (
                <HoverTip tip={git.branch} named>
                  <span className="branch">{git.branch}</span>
                </HoverTip>
              ) : null}
              {git.headChanged ? <span className="commit">· {git.head?.slice(0, 7)}</span> : null}
              {git.dirty > 0 ? <span className="dirty">有未提交的改动</span> : null}
            </span>
          ) : null}
          <When at={entry.at} />
        </span>
      </button>
    );
    if (submitted.length === 0) return row;
    // What the turn submitted, under its reply: however many, the Thread grows by these tags only (D271).
    return (
      <>
        {row}
        <div className="th-files">
          <ArtifactChips items={submitted} max={2} label={`${entry.from} 这一回合交的文件`} />
        </div>
      </>
    );
  }
  return (
    <div className={`th-row${systemWraps(entry) ? ' wraps' : ''}`}>
      <Ic name="clock" />
      <span className="bd">
        <span className="ln">
          <span className="who">系统</span>
          <span className="t">
            <NamedWords text={systemWords(entry)} workers={workers} onWorker={onWorker} />
          </span>
        </span>
        <SystemDetail entry={entry} />
      </span>
      <span className="end">
        <When at={entry.at} />
      </span>
    </div>
  );
}

/**
 * A Worker's words in a turn, folded to their first six lines when longer (CSS, so the cut follows the width) and
 * opened in place. Open or not is kept by seq for the history entry: what arrives later, or the batch taking the
 * message, does not close it again.
 */
function LongWords({ seq, text }: { seq: number; text: string }) {
  const { settle } = useContext(CallFolds);
  const [open, setOpen] = useEntryState(`worker-message:${seq}`, false);
  const [cut, setCut] = useState(false);
  const words = useRef<HTMLSpanElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    const element = words.current;
    if (!element || open) return;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);
  // Opened at the end, the words grow under the reader: the follower must not pull them up to the end.
  // Closed below their start, the reader is taken back to it rather than left further down the Thread.
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    settle();
    if (!open) words.current?.closest('.th-row')?.scrollIntoView({ block: 'nearest' });
  }, [open, settle]);
  return (
    <>
      <span ref={words} className={`full${open ? '' : ' clamp'}`}>
        {text}
      </span>
      {cut || open ? (
        <button
          type="button"
          className="lnk more"
          aria-expanded={open}
          onClick={() => {
            pressed.current = true;
            setOpen(!open);
          }}
        >
          {open ? '收起' : '展开全文'}
        </button>
      ) : null}
    </>
  );
}

/** The Workers' processes that stopped and came back in one restart, in one line. */
function RestartRow({
  entries,
  workers,
  onWorker,
}: {
  entries: readonly ThreadEntry[];
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
}) {
  return (
    <div className="th-entry" data-anchor={entries[0]!.seq} data-holds={entries.map((entry) => entry.seq).join(' ')}>
      <div className="th-row wraps">
        <Ic name="clock" />
        <span className="bd">
          <span className="ln">
            <span className="who">系统</span>
            <span className="t">
              <NamedWords text={restartWords(entries)} workers={workers} onWorker={onWorker} />
            </span>
          </span>
        </span>
        <span className="end">
          <When at={entries[0]!.at} />
        </span>
      </div>
    </div>
  );
}

/** The words a system record carries beyond its line, each whole (the due reminders'). */
function SystemDetail({ entry }: { entry: ThreadEntry }) {
  return systemDetail(entry).map((text, index) => (
    <span key={index} className="full">
      {text}
    </span>
  ));
}

function Action({
  row,
  workers,
  onWorker,
  asked,
  ended,
}: {
  row: ActionRow;
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
  asked: Asked;
  ended: boolean;
}) {
  const debug = useDebug();
  const live = useContext(LiveWorkers) ?? workers;
  if (row.kind === 'question')
    return <AskedAt entry={row.entry} workers={workers} onWorker={onWorker} asked={asked} ended={ended} />;
  if (row.kind === 'issue') return <IssueCallCard entry={row.entry} call={row.call} />;
  // What it was opened with, the role's defaults included, is in its registration, not in the call.
  const opened = row.kind === 'open_worker' ? live.find((worker) => worker.name === row.name) : undefined;
  if (row.kind === 'open_worker')
    return (
      <button type="button" className="th-row mk" onClick={() => onWorker(row.name)}>
        <Ic name="bot" />
        <span className="bd">
          <span className="ln">
            <span className="t">
              创建 <WorkerName name={row.name} workers={workers} />
              {row.role ? <span className="role">{row.role}</span> : null}
              {opened ? (
                <span className="model">
                  {row.role ? '· ' : ''}
                  {workerFacts(opened).setup}
                </span>
              ) : null}
            </span>
          </span>
          <span className="sub">
            {row.task ? <span className="tid">{row.task}</span> : null}
            {firstLine(row.message)}
          </span>
        </span>
        <span className="end">
          <When at={row.entry.at} />
        </span>
      </button>
    );
  if (row.kind === 'message_worker')
    return (
      <button type="button" className="th-row" onClick={() => onWorker(row.name)}>
        <Ic name="send" />
        <span className="bd">
          <span className="ln">
            <span className="t">
              发给 <WorkerName name={row.name} workers={workers} />：{firstLine(row.message)}
            </span>
          </span>
        </span>
        <span className="end">
          <When at={row.entry.at} />
        </span>
      </button>
    );
  if (row.kind === 'archive_worker')
    return (
      <button type="button" className="th-row" onClick={() => onWorker(row.name)}>
        <Ic name="archive" />
        <span className="bd">
          <span className="ln">
            <span className="t">
              归档 <WorkerName name={row.name} workers={workers} />
            </span>
          </span>
        </span>
        <span className="end">
          <When at={row.entry.at} />
        </span>
      </button>
    );
  return (
    <div className="th-row tool">
      <Ic name="tool" />
      <span className="bd">
        <span className="ln">
          <span className="t">
            {debug
              ? row.entries.map((entry, i) => (
                  <Fragment key={entry.seq}>
                    {i ? ' · ' : ''}
                    <ToolName entry={entry} label={row.labels[i]} />
                  </Fragment>
                ))
              : row.labels.join(' · ')}
          </span>
        </span>
      </span>
      <span className="end">
        <When at={row.entries[0]!.at} />
      </span>
    </div>
  );
}

/**
 * The user's words: the bubble, each placeholder of a file as its name; the files under it; and under
 * them, while the files are still being put on the device or once they never were, what became of the
 * words (API 92). Files alone with blank words have no bubble.
 */
function Said({
  entry,
  workers,
  onWorker,
}: {
  entry: ThreadEntry & { kind: 'user.message' };
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
}) {
  const held = heldWords(entry);
  const start = firstMessage(entry);
  const showIssue = useContext(OpenIssueDialog);
  const text = start?.text ?? entry.content.text;
  // Cancelled, they went to nobody.
  const direct = isCancelled(entry) ? null : sentDirectTo(entry);
  return (
    <div className="ub-wrap">
      {start && (
        <div className="th-start">
          <div className="th-tags">
            {start.issues.map((issue) => {
              const label = (
                <>
                  <span className="id">#{issue.number}</span>
                  {issue.title}
                </>
              );
              return showIssue ? (
                <button
                  key={issue.id}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={(event) => showIssue(issue.number, event.currentTarget)}
                >
                  {label}
                </button>
              ) : (
                <span key={issue.id}>{label}</span>
              );
            })}
          </div>
          <div className="th-prefix">
            <span>系统附加</span>
            {start.prefix}
          </div>
        </div>
      )}
      {(!start || text || entry.truncated || !!entry.attachments?.length) && (
        <SentMessage
          text={text}
          at={entry.at}
          files={entry.attachments}
          preview={entry.truncated ? entry.seq : undefined}
          side={<When at={entry.at} />}
          renderText={(part) => <Inline text={part} issuesOnly={!!start} workers={workers} onWorker={onWorker} />}
        />
      )}
      {direct ? (
        <span className="ub-to">
          直接发给了 <WorkerRef name={direct} workers={workers} onWorker={onWorker} />
        </span>
      ) : null}
      {held ? (
        <span
          role="status"
          className={`px-1 pt-0.5 text-xs leading-[18px] ${held.tone === 'error' ? 'text-danger-ink' : 'text-muted-foreground'}`}
        >
          {held.text}
        </span>
      ) : null}
      <CancelButton entry={entry} place="thread" />
    </div>
  );
}

/** After the row of a talk: what became of its first words while they wait or once they never went (API 101). */
function TalkHeld({ entry }: { entry: ThreadEntry }) {
  const held = heldWords(entry);
  if (!held) return null;
  return (
    <span
      role="status"
      className={`ml-2 text-xs ${held.tone === 'error' ? 'text-danger-ink' : 'text-muted-foreground'}`}
    >
      {held.text}
    </span>
  );
}

/**
 * Between blocks: a Worker's writes (Tasks created or dropped, a comment on an Issue, a draft), a call of
 * the Router made in no block (a turn of its own, or one still going: a built-in one of an in-project
 * Router, or one on an Issue), a record of the system.
 */
function BetweenRow({
  entry,
  workers,
  onWorker,
  retried,
  switchPending,
  inProgress,
}: {
  entry: ThreadEntry;
  workers: readonly WorkerView[];
  onWorker: (name: string) => void;
  retried: boolean;
  switchPending: boolean | 'first';
  inProgress?: boolean;
}) {
  if (entry.kind === 'router.call' || entry.kind === 'worker.call')
    return <CallRow entry={entry} inProgress={inProgress} />;
  return (
    <p
      className={
        entry.kind === 'system.event' && entry.content.event === 'session_switched' ? 'th-sys th-switch' : 'th-sys'
      }
      data-anchor={entry.seq}
    >
      <Ic name="info" />
      <span>
        {entry.kind === 'router.turn_end' ? (
          firstLine(entry.content.reply)
        ) : (
          <NamedWords text={systemWords(entry, retried, switchPending)} workers={workers} onWorker={onWorker} />
        )}
        <SystemDetail entry={entry} />
      </span>
      <When at={entry.at} />
    </p>
  );
}

function CallRow({ entry, inProgress }: { entry: ThreadEntry; inProgress?: boolean }) {
  const call = issueCall(entry);
  const tasks = workerCallLine(entry);
  return (
    <div className={call || tasks ? 'th-write' : undefined} data-anchor={entry.seq} data-call="">
      {(call || tasks) && <ToolName entry={entry} />}
      {call ? (
        <IssueCallCard entry={entry} call={call} inProgress={inProgress} />
      ) : (
        <div className={tasks ? 'th-row' : 'th-row tool'}>
          <Ic name={tasks ? 'tasks' : 'tool'} />
          <span className="bd">
            <span className="ln">
              {entry.kind === 'worker.call' ? <WorkerLabel name={entry.from} /> : null}
              <span className="t">{tasks ?? <ToolName entry={entry} label={toolLabel(entry)} />}</span>
            </span>
          </span>
          <span className="end">
            {inProgress && <span>回合中</span>}
            <When at={entry.at} />
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Enter sends, Shift+Enter is a new line, Enter while picking characters in an IME does not count.
 * The draft and its send are the owner's (lib/coordinator-draft.ts): a draft waiting on a send does
 * not go again, whichever input it is typed in. Files come as on the issue form: pasted or dropped
 * into the text, their placeholders where the caret is, or picked with 「添加附件」; the words go
 * once every file is uploaded, and may then be blank.
 *
 * An `@` at the very start, with the caret in that stretch, lists the active Workers whose names start
 * with what follows (lib/coordinator-mention.ts; web.md P8); the focus stays in the input, as on the
 * ProjectPicker. A `/` there lists the commands the same way (COMMANDS), which also make the buttons under the
 * input, or the 「命令」 menu where those have no room. Up and down pick, Enter or Tab fills it in, Esc
 * closes the list until the words change. Whom the words go to is the Server's to say: the input does not mark it.
 */
function Composer({
  field,
  mobile,
  recap,
  overview,
  entries,
  now,
  empty,
  drafts,
  draftKey,
  onDraft,
  onCompose,
  onSend,
  attachments,
  workers,
  sentTo,
  mine,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  mobile?: MobileWork;
  /** Without it there is nothing to ask a Recap of, or no one to ask. */
  recap?: RecapSending;
  /** Sends `/overview` as it is; without it no one to ask. `busy`: one is asked for already. */
  overview?: { busy: boolean; ask: () => void };
  entries: readonly ThreadEntry[];
  now: Date;
  empty: boolean;
  drafts: DraftStore;
  draftKey: string;
  onDraft: (text: string) => void;
  /** An input method began picking characters in the input (DraftStore.compose); call what it returns when done. */
  onCompose: () => () => void;
  onSend: () => void;
  attachments?: boolean;
  workers: readonly WorkerView[];
  /** The Worker the last words went straight to, until the user types or sends again. */
  sentTo: string | null;
  /** 「我的消息」 on the line under the input (the desktop's). */
  mine?: ComponentProps<typeof MineButton>;
}) {
  const phone = !!mobile;
  // Read here, and not by the page: a key typed redraws the input alone.
  const draft = useDraft(drafts, draftKey);
  const box = useRef<HTMLDivElement>(null);
  // Where the caret is, for the candidates of an `@` or a `/` at the start.
  const [caret, setCaret] = useState(0);
  const files = useComposerFiles(field, draft, onDraft, attachments ? draftFiles(drafts, draftKey, draft) : undefined, {
    row: phone,
    onCaret: setCaret,
  });
  const composition = useComposition(onCompose);
  const { lastSelection } = files;
  const hold = sendHold(draft);
  // With files, a button says how they go (KI-162).
  const button = phone ? undefined : sendButton(draft);
  // The words the candidates' list was closed on with Esc.
  const [dismissed, setDismissed] = useState<string | null>(null);
  // Closed only until the words change.
  if (dismissed !== null && dismissed !== draft.text) setDismissed(null);
  const query = mentionQuery(draft.text, caret);
  const offered = new Set<CommandKey>([
    ...(recap ? (['recap'] as const) : []),
    ...(overview ? (['overview'] as const) : []),
  ]);
  const commands = query === null ? slashCandidates(draft.text, caret, offered) : [];
  // The 「命令」 menu: the phone's always, the desktop's where the line under the input has no room.
  const menuItems: CommandItem[] = COMMANDS.filter(({ key }) => offered.has(key)).map((command) => ({
    command,
    ...(command.key === 'overview' && overview?.busy ? { unavailable: '已经要了一张，写好了会出现在消息里' } : {}),
  }));
  const [menuOpen, setMenuOpen] = useState(false);
  const recapOpened = useState(false);
  const pick = (key: CommandKey) => {
    if (mobile) {
      if (key === 'recap') return mobile.open('recap', undefined, true);
      mobile.close();
    } else {
      setMenuOpen(false);
      if (key === 'recap') return recapOpened[1](true);
    }
    overview?.ask();
  };
  const candidates =
    dismissed === draft.text
      ? []
      : query === null
        ? commands.map(({ name, about }) => ({ name, about, head: name }))
        : mentionCandidates(workers, query).map(({ name, role }) => ({ name, about: role, head: `@${name}` }));
  const listing = candidates.length > 0;
  const typed = query ?? draft.text;
  const [picked, setPicked] = useState({ typed, index: 0 });
  // Other words, the first one again.
  const at = picked.typed === typed ? Math.min(picked.index, candidates.length - 1) : 0;
  const listId = useId();
  const optionId = (name: string) => `${listId}-${name}`;
  const fill = (head: string) => {
    const filled = fillStart(field.current?.value ?? draft.text, head);
    onDraft(filled.text);
    setCaret(filled.caret);
    lastSelection.current = { start: filled.caret, end: filled.caret };
    const input = field.current;
    if (input) requestAnimationFrame(() => input.setSelectionRange(filled.caret, filled.caret));
  };
  const listKeys = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!listing || event.nativeEvent.isComposing || event.keyCode === 229) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : candidates.length - 1;
      setPicked({ typed, index: (at + step) % candidates.length });
    } else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') fill(candidates[at]!.head);
    else if (event.key === 'Escape') setDismissed(draft.text);
    else return false;
    event.preventDefault();
    return true;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While the list is open, Enter picks a name: it does not send.
    if (listKeys(event)) return;
    if (phone || !submits(event)) return;
    if (!hasContent(draft) || hold !== undefined || draft.sending !== null) return;
    files.sent();
    onSend();
  };
  const remember = () => {
    const at = field.current;
    if (!at) return;
    files.remember();
    setCaret(at.selectionStart);
  };
  return (
    <>
      <Popover
        open={listing}
        onOpenChange={(open) => {
          if (!open) setDismissed(draft.text);
        }}
      >
        <PopoverAnchor asChild>
          <div ref={box} className="composer" data-dragging={files.dragging || undefined}>
            {phone && files.strip}
            {phone && files.iconPicker}
            {mobile && recap ? (
              <RecapStart recap={recap} now={now} entries={entries} mobile={mobile} box={box} field={field} />
            ) : null}
            {mobile && menuItems.length > 0 && draft.text === '' ? (
              <CommandMenu
                items={menuItems}
                phone
                open={mobile.layer === 'commands'}
                onOpenChange={(open) => (open ? mobile.open('commands') : mobile.close())}
                box={box}
                onPick={pick}
              />
            ) : null}
            <textarea
              ref={field}
              aria-label="对 Coordinator 说，或用 @名字 对某个 Worker 说"
              aria-autocomplete="list"
              aria-controls={listing ? listId : undefined}
              aria-activedescendant={listing ? optionId(candidates[at]!.name) : undefined}
              placeholder={
                phone
                  ? '对 Coordinator 说…'
                  : empty
                    ? '说要做的事，比如：给 Issue 加全文搜索，Server、Web、CLI 都要'
                    : '说要做的事，或者问进展'
              }
              rows={1}
              value={draft.text}
              onChange={(event) => {
                onDraft(event.target.value);
                // Text from an input method or dictation comes without a key: no select event follows.
                remember();
              }}
              onSelect={remember}
              onBlur={remember}
              onKeyDown={onKeyDown}
              {...composition}
              {...files.fieldProps}
            />
            {phone && (
              <button
                type="button"
                className="mob-send"
                aria-label="发送消息"
                disabled={!hasContent(draft) || hold !== undefined || draft.sending !== null}
                onClick={() => {
                  files.sent();
                  onSend();
                }}
              >
                <ArrowUp size={20} />
              </button>
            )}
            {!phone && files.strip}
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="top"
          align="start"
          className={`gap-0 p-1 ${commands.length > 0 ? 'crd-slash' : 'w-64'}`}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            // Moving the caret in the input is not leaving the list.
            if (event.target instanceof Node && field.current?.contains(event.target)) event.preventDefault();
          }}
        >
          <div id={listId} role="listbox" aria-label={commands.length > 0 ? '可以用的命令' : '直接发给哪个 Worker'}>
            {candidates.map((candidate, index) => (
              <div
                key={candidate.name}
                id={optionId(candidate.name)}
                role="option"
                aria-selected={index === at}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => fill(candidate.head)}
                className={`flex cursor-pointer items-baseline gap-2 rounded-[3px] px-2 py-1.5 ${index === at ? 'bg-accent' : 'hover:bg-accent'}`}
              >
                <span className="font-semibold">{candidate.name}</span>
                {candidate.about ? <span className="text-xs text-muted-foreground">{candidate.about}</span> : null}
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {sentTo ? (
        <p className="sent-to" role="status">
          {sentDirectNote(sentTo)}
        </p>
      ) : null}
      {!phone && (
        <div className="under">
          <span className="ap" aria-disabled="true">
            <span className="tr" />
            Autopilot
          </span>
          {recap ? (
            <RecapStart recap={recap} now={now} entries={entries} box={box} field={field} opened={recapOpened} />
          ) : null}
          {overview ? (
            <HoverTip tip="看所有工作现在各到哪了、在等谁。点了直接发出">
              <button type="button" className="rc-btn" disabled={overview.busy} onClick={overview.ask}>
                <Ic name="overview" />
                Overview
              </button>
            </HoverTip>
          ) : null}
          {menuItems.length > 0 ? (
            <CommandMenu
              items={menuItems}
              phone={false}
              open={menuOpen}
              onOpenChange={setMenuOpen}
              box={box}
              onPick={pick}
            />
          ) : null}
          {mine ? <MineButton {...mine} anchor={box} /> : null}
          {files.picker(mine ? undefined : 'ml-auto')}
          {button ? (
            <button
              type="button"
              className="send-b ml-2.5"
              aria-label="发送消息"
              disabled={button.disabled}
              onClick={() => {
                files.sent();
                onSend();
              }}
            >
              发送
            </button>
          ) : null}
        </div>
      )}
    </>
  );
}
