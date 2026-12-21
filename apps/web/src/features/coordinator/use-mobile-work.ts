import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useCoordinatorList } from '@/app/coordinator-queries.ts';
import { paths } from '@/app/paths.ts';
import { useStreamState } from '@/app/queries.ts';
import type { CoordinatorDetail } from '@/lib/api/types.ts';
import {
  advanceRound,
  fullAttention,
  mobileInbox,
  type MobileRound,
  type MobileTarget,
} from '@/lib/coordinator-mobile.ts';
import { workSearch } from '@/lib/deck-work.ts';
import type { BlockRef, ThreadEntry } from '@/lib/coordinator-thread.ts';
import { useMobileInbox } from './MobileInbox.tsx';

type Surface =
  | 'global'
  | 'menu'
  | 'quota'
  | 'items'
  | 'workers'
  | 'worker'
  | 'answer'
  | 'viewer'
  | 'message'
  | 'settings'
  | 'record'
  | 'recap'
  /** The 「命令」 menu over the input. */
  | 'commands'
  /** 「我的消息」, from the title menu. */
  | 'mine'
  | 'issue';
interface EntryState {
  fromHome?: boolean;
  deck?: { projectId: string | null };
  round?: MobileRound;
  layers?: Surface[];
}

/** One browser entry per surface, one work entry for the entire round. No draft or message in history. */
export function useMobileWork(
  phone: boolean,
  detail: CoordinatorDetail,
  names: Map<string, string>,
  now: Date,
  blocks: readonly BlockRef[],
) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const { round, fromHome, deck, layers = [] } = (location.state ?? {}) as EntryState;
  const top = layers.at(-1);
  const summary = detail.summary;
  const id = summary.id;
  const base = paths.coordinator(id);
  // Read only on the phone's round; elsewhere every push of a Coordinator would draw the work page again.
  const list = useCoordinatorList(phone && !!round, false, phone && !!round);
  const inbox = useMobileInbox(phone && round ? list.data : undefined, names, now);
  // Re-entering a round (or a push replacing a clipped row) must reconcile all its keys.
  // Only the home page requires an explicit expansion. A failed refresh waits for a tap.
  const expansion = JSON.stringify(inbox.missing.map((key) => [key, list.data?.stamps[key]]));
  const requested = useRef('');
  useEffect(() => {
    if (!inbox.missing.length) requested.current = '';
    if (!inbox.missing.length || inbox.loading || inbox.error || requested.current === expansion) return;
    requested.current = expansion;
    inbox.expand();
  }, [expansion, inbox]);
  const connected = useStreamState() === 'open';
  const [boundary, setBoundary] = useState(detail.readSeq);
  const [readFailure, setReadFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const worker = params.get('worker');
  // Closing the panel keeps the request. Changing Worker or round item also invalidates a late receipt.
  const [handBack, setHandBack] = useState<{ name: string; seq?: number; item?: string }>();
  if (
    handBack &&
    (!phone || summary.state !== 'open' || handBack.item !== round?.current || (worker && worker !== handBack.name))
  )
    setHandBack(undefined);
  const trackHandBack = (name: string) => {
    const request = { name, item: round?.current };
    setHandBack(request);
    return (entry: ThreadEntry | undefined) => {
      const receipt = entry && { ...request, seq: entry.seq };
      setHandBack((current) => (current === request ? receipt : current));
    };
  };
  const number = Number(params.get('issue'));
  const issue = Number.isSafeInteger(number) && number > 0 ? number : null;
  const task = Number(params.get('task'));
  const q = Number(params.get('question'));
  const flag = Number(params.get('flag'));
  const reply = Number(params.get('reply'));
  const router = params.get('focus') === 'router';
  const asked = detail.questions.find((item) => item.n === q);
  const answer =
    asked &&
    summary.state === 'open' &&
    detail.questions.some((item) => item.askedEntry === asked.askedEntry && item.status === 'open');
  const direct: Surface | undefined =
    worker && detail.workers.some((w) => w.name === worker)
      ? 'worker'
      : task && detail.tasks.some((t) => t.n === task)
        ? 'global'
        : answer
          ? 'answer'
          : undefined;
  // A deep link has no underlying work entry yet. Install it before pushing the requested surface.
  const seeded = useRef<string | null>(null);
  useLayoutEffect(() => {
    const requested = issue ? 'issue' : phone && direct;
    if (top || !requested || seeded.current === location.key) return;
    seeded.current = location.key;
    const options = { preventScrollReset: true, state: { fromHome, round, deck } };
    void Promise.resolve(navigate(base, { ...options, replace: true })).then(() =>
      navigate(location.pathname + location.search, {
        ...options,
        state: { fromHome, round, deck, layers: [requested] },
      }),
    );
  }, [phone, issue, top, direct, location, navigate, base, round]);
  const layer = top ?? direct;
  const open = (surface: Surface, change?: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(params);
    change?.(next);
    const stack = replace ? layers.slice(0, -1) : layers;
    void navigate(
      { search: next.toString() },
      { replace, preventScrollReset: true, state: { fromHome, round, deck, layers: [...stack, surface] } },
    );
  };
  const close = () => {
    if (top) void navigate(-1);
  };
  // Closes every layer at once. With none (a deep link still seeding its work entry) it does nothing:
  // navigate(-0) reloads the page.
  const closeToWork = () => {
    if (layers.length) void navigate(-layers.length);
  };
  const reset = () => {
    setBoundary(null);
    setReadFailure('');
    void navigate(base, { replace: true, preventScrollReset: true, state: { fromHome, round, deck } });
  };
  // Picking a target in an overlay changes the underlying work entry. Replacing the
  // overlay itself would leave a duplicate work entry between the user and home.
  const pendingTarget = useRef<MobileTarget | null>(null);
  const collapseFlag = () => {
    const next = new URLSearchParams(params);
    next.delete('flag');
    void navigate({ search: next.toString() }, { replace: true, preventScrollReset: true, state: location.state });
  };
  const replaceTarget = (target: MobileTarget) =>
    void navigate(paths.coordinator(id, { target }), {
      replace: true,
      preventScrollReset: true,
      state: { fromHome, round, deck },
    });
  useLayoutEffect(() => {
    if (top || !pendingTarget.current) return;
    const next = pendingTarget.current;
    pendingTarget.current = null;
    replaceTarget(next);
  }, [top, location.key]);
  const target = (next: MobileTarget) => {
    if (!layers.length) return replaceTarget(next);
    if (next.kind === 'question' && top === 'items')
      return open('answer', (params) => params.set('question', String(next.n)), true);
    pendingTarget.current = next;
    void navigate(-layers.length);
  };
  const home = () => {
    if (round || fromHome) void navigate(-layers.length - 1);
    else void navigate(paths.coordinators(), { replace: true });
  };
  const workerPanel = (name: string | null, session?: number, replace = false) => {
    if (!name && layers.at(-2) === 'workers') return close();
    open(
      name ? 'worker' : 'workers',
      (next) => {
        next.delete('issue');
        if (name) next.set('worker', name);
        else next.delete('worker');
        if (name && session) next.set('workerSession', String(session));
        else next.delete('workerSession');
      },
      replace || !name || layer === 'worker',
    );
  };
  const local = mobileInbox([{ ...summary, attention: fullAttention(detail) }], names, now).items;
  // needsUser goes away as soon as a retry starts. Only the original batch can settle this stop.
  const { currentBlock, needsUser } = detail.router;
  const [stopped, setStopped] = useState<number | null>(null);
  if (phone && currentBlock !== null && needsUser && currentBlock !== stopped) setStopped(currentBlock);
  const recovered = stopped !== null && blocks.some((b) => b.n === stopped && b.state === 'done');
  const recovering = stopped !== null && !recovered && summary.state === 'open';
  const blocked = needsUser || recovering;
  // The list hears of an answer later than this page does.
  const listed = inbox.items.filter((item) => item.coordinator !== id || local.some(({ key }) => key === item.key));
  const next = round && advanceRound(round, listed);
  const following = next && listed.find((item) => item.key === next.current);
  const proceed = () => {
    if (following)
      void navigate(paths.coordinator(following.coordinator, { target: following.target }), {
        replace: true,
        state: { round: next },
      });
    else home();
  };
  const unavailable =
    worker && !detail.workers.some((w) => w.name === worker)
      ? '找不到这个 Worker'
      : params.has('task') && !detail.tasks.some((t) => t.n === task)
        ? '找不到这个 Task'
        : params.has('question') && !asked
          ? '找不到这道题'
          : asked && !answer
            ? summary.state === 'ended'
              ? '这个 Coordinator 已结束，不能再作答'
              : '这道题已经结束'
            : params.has('flag') && !detail.flags.some((f) => f.n === flag && f.status === 'open')
              ? '这个 Flag 已关闭或不存在'
              : router && !needsUser && stopped === null
                ? 'Coordinator 已不再等待你处理'
                : params.has('reply') && (!Number.isSafeInteger(reply) || reply < 1 || reply > (detail.lastSeq ?? 0))
                  ? '找不到这条回复'
                  : null;
  useEffect(() => {
    setReadFailure('');
  }, [id, reply]);
  // Keep the same entry across the phone breakpoint. The viewer can be on top of the Issue.
  const issueNavigation = {
    coordinatorId: id,
    number: layers.includes('issue') ? issue : null,
    show: (n: number) => open('issue', (next) => next.set('issue', String(n)), top === 'issue'),
    close,
    closeToWork,
    visit: (name: string) => {
      if (phone) return workerPanel(name, undefined, true);
      const [next, options] = workSearch(params, { fromHome, round, deck }, { worker: name, workerSession: null });
      next.delete('issue');
      void navigate({ search: next.toString() }, options);
    },
  };
  const mobile = !phone
    ? undefined
    : {
        layer,
        surface:
          layers.findLast(
            (item) =>
              item !== 'viewer' &&
              item !== 'message' &&
              item !== 'settings' &&
              item !== 'record' &&
              item !== 'recap' &&
              item !== 'commands' &&
              item !== 'mine' &&
              item !== 'issue',
          ) ?? direct,
        layers,
        open,
        close,
        closeToWork,
        reset,
        target,
        collapseFlag,
        home,
        workerPanel,
        handBack,
        trackHandBack,
        unavailable,
        connected,
        summary,
        boundary,
        reply,
        flag,
        task,
        router,
        q,
        local,
        round,
        inbox,
        recovering,
        recovered,
        blocked,
        following,
        proceed,
        listReady: !!list.data && !list.error,
        retryList: () => void list.refetch(),
        readFailure,
        setReadFailure,
        retry,
        retryRead: () => {
          setReadFailure('');
          setRetry((value) => value + 1);
        },
        explicit: !!(worker || task || q || flag || router || reply),
      };
  return { mobile, issueNavigation };
}

export type MobileWork = NonNullable<ReturnType<typeof useMobileWork>['mobile']>;
export type IssueNavigation = ReturnType<typeof useMobileWork>['issueNavigation'];
