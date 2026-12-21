import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { FileDialog } from '../files/FileViewer.tsx';
import { IssueDialog } from './IssueDialog.tsx';
import { IssueProject, OpenIssueDialog, type OpenIssue } from './open-issue.ts';
import { useCoordinatorPresence } from './use-coordinator-presence.ts';
import type { IssueNavigation, MobileWork } from './use-mobile-work.ts';
import { MobileSurfaces } from './MobileWork.tsx';
import type {
  FileRef,
  CoordinatorArtifact,
  CoordinatorAttachment,
  CoordinatorDecision,
  CoordinatorDetail,
  CoordinatorFlag,
  CoordinatorQuestion,
  CoordinatorTaskVNext,
} from '../../lib/api/types.ts';
import type { DraftStore } from '../../lib/coordinator-draft.ts';
import { LocalImage, type LocalImageView, OpenLocalImage } from '../attachments/AttachmentStrip.tsx';
import { FileLinks, type MessageFileLinks, OpenFiles } from './MessageFiles.tsx';
import { SentMessages } from './SentMessage.tsx';
import type { HomeTarget } from '../../lib/coordinator-home.ts';
import type { CoordinatorQuota } from '../../lib/coordinator-quota.ts';
import type { CoordinatorLife, RouterSwitchAnswer } from '../../lib/coordinator-lifecycle.ts';
import { nextToExpand } from '../../lib/coordinator-answers.ts';
import { artifactId, namedArtifact, viewGroup } from '../../lib/coordinator-artifacts.ts';
import { groupWaits, type QuestionGroup, questionGroups, groupCancelled } from '../../lib/coordinator-question.ts';
import type { BlockRef, ThreadEntry } from '../../lib/coordinator-thread.ts';
import type { WorkerView } from '../../lib/coordinator-view.ts';
import { LeftColumn } from './LeftColumn.tsx';
import { DebugCalls } from './DebugCalls.tsx';
import { useViewSettings, ViewSettings } from './ViewSettings.tsx';
import type { ListToggle } from './WorkHead.tsx';
import { Artifacts, GoQuestion, RecordLinks } from './parts.tsx';
import type { RecapSending } from './RecapStart.tsx';
import { useRecordDetails } from './RecordDetail.tsx';
import { AnswerPanel, answersOf, type GroupAnswering } from './AnswerPanel.tsx';
import { type QuestionJump, ThreadColumn, type ThreadReading } from './ThreadColumn.tsx';
import { WorkersColumn, type WorkerDisplayAction, type WorkerSessionView, type WorkerTalk } from './WorkersColumn.tsx';
import { CancelMessages, type MessageCancelling } from './CancelMessage.tsx';
import { useStable, useStableOptional } from './stable.ts';
import type { ReadMark } from './use-thread-read.ts';
import './coordinator.css';
import './mobile.css';
import './deck-work.css';
import './answer-panel.css';
import './thread-nav.css';

// The three columns (kb/docs/coordinator/ui/00-layout.md) share their content with the phone:
// the Thread stays mounted with its sides as overlays. Display only: whoever renders
// it holds the data and acts on what the user does (pages/CoordinatorPage.tsx with the server, the
// demo story with its fixture). The shapes are @vibench/http's.

export interface CoordinatorWork {
  /** The name the Router or the user gave it, or null before either did. */
  title: string | null;
  titleSetBy: string | null;
  /** Open or ended, and since when: the overview's `meta`. */
  life: CoordinatorLife;
  /** Where it runs, for the title menu and the empty page: project, device, directory. */
  where: { project: string; device: string; cwd: string };
  router: CoordinatorDetail['router'];
  meta?: CoordinatorDetail['meta'];
  /** What is left of the quota it lives on, in the head; without it no button. */
  quota?: CoordinatorQuota | null;
  status: CoordinatorDetail['status'];
  flags: readonly CoordinatorFlag[];
  tasks: readonly CoordinatorTaskVNext[];
  decisions: readonly CoordinatorDecision[];
  /** All of them, by `n`; those sharing an `askedEntry` are a group. */
  questions: readonly CoordinatorQuestion[];
  /** The Router's pending reminders, soonest due first; without them no bar under the head (D296). */
  reminders?: CoordinatorDetail['reminders'];
  /** Every file a Worker submitted, each submission one (D268). */
  artifacts: readonly CoordinatorArtifact[];
  /** Registrations with what was observed of each (lib/coordinator-view.ts). */
  workers: readonly WorkerView[];
  renderThought?: (sessionId: string) => ReactNode;
  /** The Thread's entries at hand, any order. */
  entries: readonly ThreadEntry[];
  /** The blocks those entries are placed in, with their state. */
  blocks: readonly BlockRef[];
  /** The project whose Issues the Thread's Issue cards go to; without it they have no links. */
  projectId?: string;
  /** The starts a Recap can be asked from; without them it cannot be asked. */
  recap?: CoordinatorDetail['recap'];
  /** Where the newest Overview is, for a page that only holds history. */
  overviewCard?: CoordinatorDetail['overviewCard'];
  /** Given by the page in the desktop layout, so that reading is reported; the phone has its own. */
  readMark?: ReadMark;
}

/** What the user can do to the Coordinator itself; a menu item or button shows only with its action. */
export interface CoordinatorActions {
  /** The new name exactly as typed; the server trims it. */
  onRename?: (text: string) => void;
  onEnd?: () => void;
  onReopen?: () => void;
  routerPending?: boolean;
  threshold?: import('./use-router-threshold.ts').RouterThreshold;
  /** Another try for a Router that stopped or waits. */
  onRetry?: () => void | Promise<unknown>;
  onReloadPreference?: () => Promise<string[]>;
  /** A new Router session: resolves with what the server did and the Router as it answered, rejects with why not. */
  onSwitchRouterModel?: (
    input: import('@/lib/api/types.ts').CoordinatorRouterModelInput,
  ) => Promise<RouterSwitchAnswer>;
  onSwitchRouter?: () => Promise<RouterSwitchAnswer>;
  /** Display preferences stay editable after the Coordinator ends. */
  onWorkerDisplay?: WorkerDisplayAction;
  onArchiveWorker?: (name: string) => Promise<void>;
  /** A new session for a full-context Worker at its next input; rejects with why not. */
  onSwitchWorker?: (name: string) => Promise<void>;
  /** Cancels words of the user nobody was given yet. */
  cancelling?: MessageCancelling;
}

/** What the viewer is open on: a group of Artifacts, or the files of one message, and the one shown. */
export interface FileView {
  files: readonly (CoordinatorArtifact | CoordinatorAttachment)[];
  /** Every Artifact of the Coordinator, where the versions of the one shown are found. */
  list: readonly CoordinatorArtifact[];
  index: number;
  onIndex: (index: number) => void;
  /** Shows another version of the file in its place; the others of the group stay as they are. */
  onVersion: (id: string) => void;
  onClose: () => void;
  /** A Worker named in the viewer: it closes, the Workers column goes to its session. */
  onWorker: (name: string) => void;
}

/** The viewer's group as held: Artifacts by full ID, so a list read again does not shift what is shown. */
type Viewing =
  | { kind: 'issue'; issueId: string; files: FileRef[]; index: number }
  | { kind: 'draft'; image: LocalImageView }
  | { kind: 'artifacts'; ids: readonly string[]; index: number }
  | { kind: 'files'; files: readonly CoordinatorAttachment[]; index: number };

export interface CoordinatorWorkPageProps extends CoordinatorActions {
  mobile?: MobileWork;
  issueNavigation?: IssueNavigation;
  work: CoordinatorWork;
  now: Date;
  /** The Worker whose session takes the Workers column, or null for the list. */
  openWorker: string | null;
  /** That Worker's session; null while no Worker is open. */
  session: WorkerSessionView | null;
  /** The Thread beyond what is drawn: what is still being read, and what can be read. */
  reading?: ThreadReading;
  /** Why the last command did not go through. */
  commandError?: string | null;
  /** Tasks that just changed, drawn with a short flash. */
  freshTasks?: ReadonlySet<number>;
  /** What the user came for from the home page: a Flag to find on the left, a Question to answer. */
  focus?: HomeTarget | null;
  /** Changes when the user asks for the same `focus` again: gone to once more. */
  focusToken?: string;
  /** The Task the user went to from a Worker's chip (`?task=`): scrolled to and flashed on the left. */
  focusTask?: number | null;
  /** Goes to a Task on the left; without it the chips only show. */
  onTask?: (n: number) => void;
  /** Without it the group cards only show. */
  answering?: GroupAnswering;
  /** Opens a Worker's session (`session`: that one by its number, else the current one), or the list (null). */
  onOpenWorker: (name: string | null, session?: number) => void;
  onWorkerSession?: (number: number) => void;
  /**
   * Where what the user is writing to the Router is held, with the send it may be waiting on, and its key
   * there. Held by whoever renders the page, one per Coordinator (lib/coordinator-draft.ts, use-draft-store.ts),
   * so it outlives the input: an End takes the input away, going home unmounts the page. The input reads
   * it itself (useDraft): a key typed does not redraw the page.
   */
  drafts: DraftStore;
  draftKey: string;
  onDraft: (text: string) => void;
  /** An input method began picking characters in the input (DraftStore.compose); call what it returns when done. */
  onCompose: () => () => void;
  /** Enter on a draft that is not blank and not already waiting: the owner sends it, exactly as typed. */
  onSend: () => void;
  /** Sends a command (`/recap`, `/overview`) past the draft (RecapStart.tsx); without it no buttons. */
  onCommand?: RecapSending['send'];
  /** The Worker the last words from the Router's input went straight to, until the user types or sends again. */
  sentTo?: string | null;
  /** Talking with Workers in their sessions; without it they are read only. Not offered once ended. */
  talk?: WorkerTalk;
  /** Files can go with the words (features/attachments, the draft's in `drafts`); without it the input takes words only. */
  attachments?: boolean;
  /** Where the files of the user's words are read; without it their tiles do not open. */
  files?: MessageFileLinks;
  /**
   * The viewer of the Coordinator's files, drawn while one is open. It reads the files, so whoever
   * holds the data gives it; without it the Artifacts and the attachments are listed and do not open.
   */
  viewer?: (view: FileView) => ReactNode;
  onHome?: () => void;
  /** A line under the Thread's head, for 设置向导; `menu` opens the title menu. */
  strip?: (menu: () => void) => ReactNode;
  /** The list of every Coordinator over the left column; none on the phone. */
  list?: ListToggle;
}

const NONE: ReadonlySet<number> = new Set();

/** The one answer panel: its group, the Question unfolded, and the column it stands in. */
interface OpenPanel {
  group: number;
  n: number | null;
  host: 'thread' | 'worker';
  token: number;
  maximized: boolean;
}

export function CoordinatorWorkPage({
  mobile,
  issueNavigation,
  work,
  now,
  openWorker,
  session,
  reading,
  commandError = null,
  freshTasks = NONE,
  focus = null,
  focusToken = '',
  focusTask = null,
  onTask,
  answering,
  onOpenWorker: openWorkerGiven,
  onWorkerSession,
  drafts,
  draftKey,
  onDraft,
  onCompose,
  onSend,
  onCommand,
  sentTo = null,
  talk,
  attachments,
  files,
  viewer,
  onHome,
  strip,
  list,
  ...actions
}: CoordinatorWorkPageProps) {
  useCoordinatorPresence(
    mobile?.summary.id ?? work.readMark?.id,
    mobile?.connected ?? work.readMark?.connected ?? false,
  );
  // The same function throughout: what draws Markdown with it (Rich) is skipped while nothing else changed.
  const closeRef = useRef<() => void>(() => {});
  const onOpenWorker = useStable((...args: Parameters<typeof openWorkerGiven>) => {
    closeRef.current();
    return openWorkerGiven(...args);
  });
  const ended = work.life.state === 'ended';
  const settings = useViewSettings();
  const groups = questionGroups(work.questions);
  const canAnswer = answering !== undefined && !ended;
  const [panel, setPanel] = useState<OpenPanel | null>(null);
  const [jump, setJump] = useState<QuestionJump | null>(null);
  const [reply, setReply] = useState<{ sessionId: string; turn: number }>();
  const goSource = (entry: ThreadEntry) => {
    if (entry.kind === 'worker.turn_end') {
      const { workerSession, sessionNumber, turn } = entry.content;
      setReply({ sessionId: workerSession, turn });
      if (!mobile && panel?.host === 'worker' && !panel.maximized) setPanel(null);
      onOpenWorker(entry.from, sessionNumber);
    } else if (entry.kind === 'router.turn_end') {
      if (mobile) mobile.target({ kind: 'reply', n: entry.seq });
      else {
        setPanel(null);
        setJump((held) => ({ reply: entry.seq, token: (held?.token ?? 0) + 1 }));
      }
    }
  };
  /** Takes the user to where Question `n` was asked. */
  const goCard = (n: number) => setJump((held) => ({ n, token: (held?.token ?? 0) + 1 }));
  const openPanel = (group: QuestionGroup, host: OpenPanel['host'], n?: number) => {
    if (!canAnswer || !groupWaits(group)) return;
    const wanted = group.questions.some((question) => question.n === n && question.status === 'open');
    const draft = answering.draft(group);
    const resume =
      draft.current !== undefined &&
      (n === undefined || (mobile && n === group.questions.find((q) => q.status === 'open')?.n));
    const first = resume ? (draft.current ?? null) : wanted ? n! : nextToExpand(group.questions, draft, 0);
    setPanel((held) => {
      // The row of the group already open leaves what is unfolded alone.
      const same = n === undefined && held?.group === group.askedEntry;
      return {
        group: group.askedEntry,
        host,
        maximized: same && held.maximized,
        n: same ? held.n : first,
        token: (held?.token ?? 0) + 1,
      };
    });
  };
  /** A short ID or the address: the panel while its group can be answered, else its card. */
  const goQuestion = (n: number, fromUrl = false) => {
    const group = groups.find((each) => each.questions.some((question) => question.n === n));
    if (!group) return;
    if (mobile && !fromUrl && canAnswer && groupWaits(group)) {
      mobile.open(
        'answer',
        (next) => next.set('question', String(n)),
        mobile.layer === 'items' || mobile.layer === 'answer',
      );
      return;
    }
    if (canAnswer && groupWaits(group)) openPanel(group, 'thread', n);
    else goCard(n);
  };
  // The Question the address names, once the page has it: a page drawn from the cache may not yet.
  const came = focus?.kind === 'question' ? focus.n : null;
  const [pending, setPending] = useState(came);
  const cameBy = came === null ? null : came + ' ' + focusToken;
  const [cameLast, setCameLast] = useState(cameBy);
  if (cameBy !== cameLast) {
    setCameLast(cameBy);
    setPending(came);
  } else if (pending !== null && work.questions.some((question) => question.n === pending)) {
    setPending(null);
    goQuestion(pending, true);
  }
  // The group the panel is open on, while there is something to say about it there: answered by a
  // submission, ended, or the Worker's session it stood in left behind, the panel is gone.
  const shown = panel ? groups.find((group) => group.askedEntry === panel.group) : undefined;
  const stays =
    panel !== null &&
    canAnswer &&
    shown !== undefined &&
    (groupWaits(shown) || groupCancelled(shown)) &&
    (panel.host === 'thread' || panel.maximized || openWorker === shown.forWorker);
  if (panel && (!stays || (mobile && !came))) setPanel(null);
  useEffect(() => {
    if (
      mobile?.layer === 'answer' &&
      !stays &&
      came &&
      (ended || work.questions.some((q) => q.n === came && q.status !== 'open'))
    )
      mobile.close();
  }, [mobile?.layer, stays, came, work.questions, ended]);
  const choose = (group: QuestionGroup, host: OpenPanel['host']) => {
    if (!mobile) openPanel(group, host);
    else goQuestion(group.questions.find((q) => q.status === 'open')!.n);
  };
  const closePanel = (group: number) => setPanel((held) => (held?.group === group ? null : held));
  const drawn = (host: OpenPanel['host']): ReactNode =>
    panel && stays && (panel.maximized || mobile ? 'thread' : panel.host) === host ? (
      <AnswerPanel
        key={panel.group}
        phone={!!mobile}
        blocked={mobile?.blocked ?? work.router.needsUser}
        maximized={panel.maximized}
        onMaximize={(maximized) =>
          setPanel(
            (held) =>
              held && {
                ...held,
                maximized,
                host: openWorker === shown.forWorker ? held.host : 'thread',
              },
          )
        }
        group={shown}
        groups={groups}
        expanded={panel.n}
        token={panel.token}
        answering={answering}
        workers={work.workers}
        onWorker={onOpenWorker}
        onSource={goSource}
        onExpand={(n) => setPanel((held) => (held ? { ...held, n } : held))}
        onSubmit={() => {
          const { askedEntry } = shown;
          // A receipt arriving after the user moved to another group closes nothing there.
          void answering.submit(askedEntry, answersOf(shown, answering)).then((sent) => {
            if (sent && !mobile) closePanel(askedEntry);
          });
        }}
        onClose={() => (mobile ? mobile.close() : closePanel(shown.askedEntry))}
      />
    ) : null;
  // A failure is told on the panel while one is open, else above the input.
  const failures = stays ? [] : (answering?.failures ?? []);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const previousLayer = useRef(mobile?.layer);
  useEffect(() => {
    if (mobile && previousLayer.current === 'viewer' && mobile.layer !== 'viewer') setViewing(null);
    if (mobile) previousLayer.current = mobile.layer;
  }, [mobile?.layer]);
  const showFile = (value: Viewing) => {
    setViewing(value);
    mobile?.open('viewer');
  };
  const openArtifact = (opened: CoordinatorArtifact, among?: readonly CoordinatorArtifact[]) => {
    const group = viewGroup(work.artifacts, opened, among);
    showFile({ kind: 'artifacts', ids: group.map(artifactId), index: group.indexOf(opened) });
  };
  const visible = mobile && mobile.layer !== 'viewer' ? null : viewing;
  const viewed =
    visible?.kind === 'artifacts'
      ? visible.ids.flatMap((id) => namedArtifact(id, work.artifacts) ?? [])
      : visible?.kind === 'files'
        ? visible.files
        : [];
  const close = () => (mobile ? mobile.close() : setViewing(null));
  const routerInput = useRef<HTMLTextAreaElement>(null);
  const records = useRecordDetails(work, mobile, onOpenWorker);
  const [origin, setOrigin] = useState<{ opener: HTMLElement; comment?: Parameters<OpenIssue>[2]; n: number }>();
  useEffect(() => {
    if (!issueNavigation?.number) setOrigin(undefined);
  }, [issueNavigation?.number]);
  const openIssue: OpenIssue | null = issueNavigation
    ? (n, opener, comment) => {
        setOrigin({ n, opener, comment });
        issueNavigation.show(n);
      }
    : null;
  const surface = mobile?.surface;
  // What the Thread's blocks read from here stays the same while it does: they are skipped then (stable.ts).
  const toQuestion = useStable(goQuestion);
  const open = useStableOptional(viewer ? openArtifact : undefined);
  const artifacts = useMemo(() => ({ list: work.artifacts, open }), [work.artifacts, open]);
  const openFiles = useStableOptional(
    viewer
      ? (sent: readonly CoordinatorAttachment[], index: number) => showFile({ kind: 'files', files: sent, index })
      : undefined,
  );
  const openImage = useStableOptional(
    mobile ? (image: LocalImageView) => showFile({ kind: 'draft', image }) : undefined,
  );
  const toIssue = useStableOptional(openIssue ?? undefined);
  const recordOpen = useStable(records.links.open);
  const { phone: recordsPhone, previews } = records.links;
  const recordLinks = useMemo(
    () => ({ phone: recordsPhone, previews, open: recordOpen }),
    [recordsPhone, previews, recordOpen],
  );
  const held = ended ? undefined : actions.cancelling;
  const cancel = useStableOptional(held?.cancel);
  const failure = held?.failure ?? null;
  const pendingCancels = held?.pending;
  const cancelling = useMemo(
    () => (cancel && pendingCancels ? { pending: pendingCancels, failure, cancel } : null),
    [cancel, pendingCancels, failure],
  );
  const page = (
    <GoQuestion value={toQuestion}>
      <Artifacts value={artifacts}>
        <OpenFiles value={openFiles ?? null}>
          <div
            className={mobile ? 'crd mobile' : 'crd'}
            data-surface={surface}
            data-times={settings.display.times ? 'always' : undefined}
          >
            <DebugCalls enabled={settings.display.debug} closeRef={closeRef}>
              <SentMessages mobile={mobile} links={files} load={reading?.onFull}>
                <LeftColumn
                  closeGlobal={mobile?.layer === 'global' ? mobile.close : undefined}
                  title={work.title}
                  phone={!!mobile}
                  onRecord={records.links.open}
                  status={work.status}
                  flags={work.flags}
                  tasks={work.tasks}
                  decisions={work.decisions}
                  artifacts={work.artifacts}
                  workers={work.workers}
                  fresh={freshTasks}
                  focusFlag={focus?.kind === 'flag' ? focus.n : null}
                  focusTask={focusTask}
                  now={now}
                  onHome={onHome}
                  list={list}
                  settings={<ViewSettings {...settings} mobile={mobile} />}
                  onWorker={onOpenWorker}
                />
                <div className="split" />
                <ThreadColumn
                  routerInput={routerInput}
                  mobile={mobile}
                  folded={!settings.display.calls}
                  onFolded={(folded) => settings.change({ ...settings.display, calls: !folded })}
                  work={work}
                  onWorker={onOpenWorker}
                  drafts={drafts}
                  draftKey={draftKey}
                  onDraft={onDraft}
                  onCompose={onCompose}
                  onSend={onSend}
                  onCommand={onCommand}
                  onEntry={(seq) => {
                    if (!mobile) setPanel(null);
                    setJump((held) => ({ entry: seq, token: (held?.token ?? 0) + 1 }));
                  }}
                  readEntry={answering?.readEntry}
                  sentTo={sentTo}
                  attachments={attachments}
                  files={files}
                  reading={reading}
                  commandError={commandError}
                  now={now}
                  jump={jump}
                  onCard={goCard}
                  onGroup={canAnswer ? (group) => choose(group, 'thread') : undefined}
                  panel={mobile ? null : drawn('thread')}
                  failures={failures}
                  strip={strip}
                  {...actions}
                />
                <div className="split" />
                <FileLinks.Provider value={files}>
                  <WorkersColumn
                    phone={!!mobile}
                    blocks={work.blocks}
                    onClose={mobile?.closeToWork}
                    workers={work.workers}
                    entries={work.entries}
                    showTools={settings.display.tools}
                    renderThought={
                      !ended && settings.display.thought && (!mobile || mobile.layer === 'workers')
                        ? work.renderThought
                        : undefined
                    }
                    tasks={work.tasks}
                    questions={work.questions}
                    ended={ended}
                    endedAt={work.life.endedAt}
                    onGroup={canAnswer ? (group) => choose(group, 'worker') : undefined}
                    panel={mobile ? null : drawn('worker')}
                    open={openWorker}
                    session={
                      session && reply && session.sessionId === reply.sessionId
                        ? { ...session, focusReply: { turn: reply.turn, done: () => setReply(undefined) } }
                        : session
                    }
                    now={now}
                    onOpen={onOpenWorker}
                    onSession={onWorkerSession}
                    onDisplay={actions.onWorkerDisplay}
                    onArchive={ended ? undefined : actions.onArchiveWorker}
                    onSwitch={ended ? undefined : actions.onSwitchWorker}
                    onTask={onTask}
                    talk={ended ? undefined : talk}
                  />
                </FileLinks.Provider>
                {mobile && <MobileSurfaces mobile={mobile} answer={drawn('thread')} hasViewer={!!viewing} />}
              </SentMessages>
            </DebugCalls>
            {issueNavigation?.number && work.projectId ? (
              <IssueDialog
                n={issueNavigation.number}
                projectId={work.projectId}
                navigation={issueNavigation}
                routerInput={routerInput}
                opener={origin?.opener ?? null}
                comment={origin?.n === issueNavigation.number ? origin.comment : undefined}
                view={(issueId, files, index) => showFile({ kind: 'issue', issueId, files, index })}
                mention={
                  ended
                    ? undefined
                    : (n) => {
                        setPanel((held) => (held?.maximized ? { ...held, maximized: false, host: 'thread' } : held));
                        onDraft(drafts.get(draftKey).text + '#' + n + ' ');
                      }
                }
              />
            ) : (
              records.dialog
            )}
          </div>
          {visible?.kind === 'issue' && (
            <FileDialog
              issueId={visible.issueId}
              files={visible.files}
              index={visible.index}
              onIndex={(index) => setViewing({ ...visible, index })}
              onClose={close}
            />
          )}
          {visible?.kind === 'draft' && <LocalImage {...visible.image} onClose={close} />}
          {viewer && visible && visible.kind !== 'draft' && viewed.length > 0
            ? viewer({
                files: viewed,
                list: work.artifacts,
                index: Math.min(visible.index, viewed.length - 1),
                onIndex: (index) => setViewing({ ...visible, index }),
                onVersion: (id) => {
                  if (visible.kind === 'artifacts')
                    setViewing({ ...visible, ids: visible.ids.with(visible.index, id) });
                },
                onClose: close,
                onWorker: (name) => {
                  if (mobile) return mobile.workerPanel(name, undefined, true);
                  close();
                  onOpenWorker(name);
                },
              })
            : null}
        </OpenFiles>
      </Artifacts>
    </GoQuestion>
  );
  return (
    <OpenLocalImage value={openImage ?? null}>
      <IssueProject.Provider value={work.projectId}>
        <OpenIssueDialog value={toIssue ?? null}>
          <RecordLinks value={recordLinks}>
            <CancelMessages value={cancelling}>{page}</CancelMessages>
          </RecordLinks>
        </OpenIssueDialog>
      </IssueProject.Provider>
    </OpenLocalImage>
  );
}
