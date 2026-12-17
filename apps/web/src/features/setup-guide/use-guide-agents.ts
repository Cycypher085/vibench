import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useEffectEvent, useRef } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { agentRow, GUIDE_AGENTS, type GuideAgent, RECHECK_AFTER_MS } from '@/lib/setup-guide.ts';
import { useGuide, useOffline } from './parts.tsx';

/**
 * The three agents on the guide's device, each asked by itself: the first to answer is shown without waiting
 * for the slowest. The Server works out the step from what it was answered, so the guide is read again after.
 */
export function useGuideAgents() {
  const { device } = useGuide().guide;
  const offline = useOffline();
  const client = useQueryClient();
  const id = device?.id ?? '';
  const asked = useRef(0);
  const read = useCallback(
    async (agent: GuideAgent, refresh: boolean) => {
      asked.current = Date.now();
      const entries = await api.listAgents(id, undefined, refresh, agent);
      sync.refreshSetupGuide();
      return entries;
    },
    [id],
  );
  const queries = useQueries({
    queries: GUIDE_AGENTS.map((agent) => ({
      queryKey: queryKeys.guideAgent(id, agent),
      queryFn: () => read(agent, false),
      enabled: !offline,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    })),
  });
  const checking = queries.some(({ isFetching }) => isFetching);
  const recheck = useCallback(() => {
    for (const agent of GUIDE_AGENTS)
      void client
        .fetchQuery({ queryKey: queryKeys.guideAgent(id, agent), queryFn: () => read(agent, true), staleTime: 0, retry: false })
        // The row says so: the query keeps its error.
        .catch(() => undefined);
  }, [client, id, read]);
  const rows = GUIDE_AGENTS.map((agent, i) => {
    const { data, error, isFetching } = queries[i]!;
    const row = agentRow(agent, data, device?.name);
    // One that works stays as it is while it is looked at again.
    if (isFetching && !offline && row.state !== 'ready') return { ...row, state: 'checking' as const };
    return !data && error ? { ...row, state: 'unanswered' as const, reason: error.message } : row;
  });
  return { rows, checking, offline, recheck, askedAt: asked };
}

/** The user comes back from the terminal: look again, not more than once in RECHECK_AFTER_MS. */
export function useRecheckOnReturn({ checking, offline, recheck, askedAt }: ReturnType<typeof useGuideAgents>): void {
  const onReturn = useEffectEvent(() => {
    if (document.visibilityState !== 'visible' || checking || offline) return;
    if (Date.now() - askedAt.current > RECHECK_AFTER_MS) recheck();
  });
  useEffect(() => {
    const listen = () => onReturn();
    window.addEventListener('focus', listen);
    document.addEventListener('visibilitychange', listen);
    return () => {
      window.removeEventListener('focus', listen);
      document.removeEventListener('visibilitychange', listen);
    };
  }, []);
}
