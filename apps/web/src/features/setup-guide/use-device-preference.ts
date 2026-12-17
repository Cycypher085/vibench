import { useQuery } from '@tanstack/react-query';
import { api } from '@/app/runtime.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { useGuide, useOffline } from './parts.tsx';

/** What a Coordinator on the guide's device would run on now, read again whenever a step that shows it opens. */
export function useDevicePreference() {
  const id = useGuide().guide.device?.id ?? '';
  const offline = useOffline();
  return useQuery({
    queryKey: queryKeys.devicePreference(id),
    queryFn: () => api.getDeviceCoordinatorPreference(id),
    enabled: !offline,
    staleTime: 0,
    retry: false,
  });
}
