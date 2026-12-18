import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { CATCH_UP_MS, startCatchUp } from '@/lib/catch-up.ts';
import type { CoordinatorTaskVNext } from '@/lib/api/types.ts';
import type {
  CoordinatorList,
  CoordinatorOverview,
  CoordinatorThreadCache,
  CoordinatorThreadShown,
} from '@/lib/coordinator-sync.ts';
import { threadShown } from '@/lib/coordinator-thread-cache.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { useStreamState } from './queries.ts';
import { api, stream, sync, version } from './runtime.ts';

// The Coordinator pages' reads. The cache is written by the sync alone (lib/coordinator-sync.ts); a
// page says here what it looks at, so that pushes, a new connection and the catch-up read that again.

/** How long to wait for the push channel before reading anyway. */
const STREAM_WAIT_MS = 2500;

const configured = Number(import.meta.env.VITE_COORDINATOR_CATCHUP_MS);

const PUSH_ONLY = {
  staleTime: Number.POSITIVE_INFINITY,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

/**
 * The first read waits for the push channel, so that nothing between the two is lost. The wait ending while the
 * channel is open changes nothing and is not said: the page using this would be drawn again for it. It is said
 * once the channel closes after it.
 */
function useStreamWaited(): boolean {
  const open = useStreamState() === 'open';
  const [waited, setWaited] = useState(false);
  const passed = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      passed.current = true;
      if (stream.state !== 'open') setWaited(true);
    }, STREAM_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!open && passed.current) setWaited(true);
  }, [open]);
  return open || waited;
}

function useCatchUp(active = true): void {
  useEffect(
    () =>
      active
        ? startCatchUp({
            run: () => sync.coordinators.poke(),
            intervalMs: configured > 0 ? configured : CATCH_UP_MS,
            page: document,
            allowed: () => !['mismatch', 'unreadable'].includes(version.state.status),
          })
        : undefined,
    [active],
  );
}

/** A page back on what it read before reads it again: it may have changed while nobody watched. */
function readAgain(held: boolean, read: () => Promise<void>): void {
  if (held) read().catch((error: unknown) => console.warn('could not read the Coordinator again', error));
}

/**
 * `subscribed`: false where the list is not read while `active` is false (the desktop work page's phone hook):
 * a push of any Coordinator changes the list, and a subscribed owner would be drawn again for nothing.
 */
export function useCoordinatorList(active = true, ownClock = true, subscribed = true) {
  const enabled = useStreamWaited();
  useCatchUp(active && ownClock);
  useEffect(() => {
    if (!active) return;
    const release = sync.coordinators.watchList();
    readAgain(sync.coordinators.list() !== undefined, () => sync.coordinators.refreshList());
    return release;
  }, [active]);
  return useQuery<CoordinatorList>({
    queryKey: queryKeys.coordinators,
    queryFn: () => sync.coordinators.loadList(),
    enabled: active && enabled,
    subscribed,
    ...PUSH_ONLY,
  });
}

/** One Coordinator: its overview, and the pages of its Thread loaded so far. */
export function useCoordinator(id: string) {
  const enabled = useStreamWaited();
  useCatchUp();
  useEffect(() => {
    const release = sync.coordinators.watch(id);
    readAgain(sync.coordinators.detail(id) !== undefined, () => sync.coordinators.refresh(id));
    return release;
  }, [id]);
  const overview = useQuery<CoordinatorOverview>({
    queryKey: queryKeys.coordinator(id),
    queryFn: () => sync.coordinators.loadDetail(id),
    enabled,
    ...PUSH_ONLY,
  });
  // Only what the page draws: a read that brought nothing new leaves it as it was and the page is not told.
  const thread = useQuery<CoordinatorThreadCache, Error, CoordinatorThreadShown>({
    queryKey: queryKeys.coordinatorThread(id),
    queryFn: skipToken,
    select: threadShown,
  });
  return { overview, thread: thread.data };
}

/** A Worker session open in the right column: caught up along with the page. */
export function useWatchedSession(sessionId: string | undefined): void {
  useEffect(() => (sessionId ? sync.coordinators.watchSession(sessionId) : undefined), [sessionId]);
}

export function useCoordinatorTask(id: string, task: CoordinatorTaskVNext) {
  return useQuery({
    queryKey: queryKeys.coordinatorTask(id, task.n, task.updatedAt, task.latestNote?.at),
    queryFn: () => api.getCoordinatorTask(id, task.n),
    placeholderData: keepPreviousData,
    retry: false,
    ...PUSH_ONLY,
  });
}
