import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { keepWhileRunning, updateOutcome, type UpdateStart, updateStart } from '@/lib/agent-versions.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { AgentEntry, AgentId, AgentVersion, Device } from '@/lib/api/types.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { requestFault, type useRefreshes } from './use-device-agents.ts';

/** How often a running update is looked at: nothing is pushed. */
const POLL_MS = 2_000;

/** The versions of the device's agents. The Server may wait for the device, up to about 20 seconds. */
export function useAgentVersions(deviceId: string) {
  const client = useQueryClient();
  const queryKey = queryKeys.agentVersions(deviceId);
  return useQuery({
    queryKey,
    queryFn: async () =>
      keepWhileRunning(client.getQueryData<AgentVersion[]>(queryKey), await api.listAgentVersions(deviceId)),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state: { data } }) =>
      data?.some(({ update }) => update.state === 'running') ? POLL_MS : false,
    refetchIntervalInBackground: false,
  });
}

/**
 * The updates the Server runs, as the page sees them start and end: whoever started them, and also when the page
 * was left meanwhile. What one brought is said like what a refresh found.
 */
export function useUpdates(keyPreview: string | null, { say, clear }: ReturnType<typeof useRefreshes>) {
  const client = useQueryClient();
  const starts = useRef(new Map<string, UpdateStart>());

  const finish = useCallback(
    async (device: Device, release: AgentVersion, start: UpdateStart) => {
      const { agent } = release;
      // The Server has checked the agent again already: this reads what it holds.
      const after = await api.listAgents(device.id, undefined, false, agent).catch(() => undefined);
      if (after) await sync.storeDeviceAgent(device.id, agent, after);
      say(device.id, agent, updateOutcome({ agent, start, release, after, device: device.name, keyPreview }));
    },
    [keyPreview, say],
  );

  const follow = useCallback(
    (device: Device, releases: readonly AgentVersion[]) => {
      for (const release of releases) {
        const { agent, update } = release;
        const key = `${device.id}/${agent}`;
        const queryKey = queryKeys.deviceAgent(device.id, agent);
        const start = starts.current.get(key);
        if (update.state === 'running') {
          if (start) continue;
          starts.current.set(key, updateStart(client.getQueryData<AgentEntry[]>(queryKey), release));
          clear(device.id, agent);
        } else if (start) {
          starts.current.delete(key);
          if (update.state === 'idle') void finish(device, release, start);
          // It may have installed something before it failed; the Server does not check the models then.
          else void client.invalidateQueries({ queryKey, exact: true });
        }
      }
    },
    [clear, client, finish],
  );

  /** Why the update was not started, without a full stop; null once it runs. */
  const start = useCallback(
    async (device: Device, agent: AgentId): Promise<string | null> => {
      try {
        await sync.storeAgentVersion(device.id, await api.updateAgent(device.id, agent));
        return null;
      } catch (error) {
        // An answer that was lost may have been a yes.
        void client.invalidateQueries({ queryKey: queryKeys.agentVersions(device.id), exact: true });
        if (error instanceof ApiError && error.code === 'agent_update_running') return null;
        return requestFault(error, agent, device.name);
      }
    },
    [client],
  );

  return { follow, start };
}
