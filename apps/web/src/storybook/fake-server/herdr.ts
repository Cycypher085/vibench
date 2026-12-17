import type { ApiClient } from '@/lib/api/client.ts';
import type { Stage } from './stage.ts';
export function herdrCalls(stage: Stage): Pick<ApiClient, 'herdr'> {
  return { herdr: () => stage.answer('herdr', () => stage.world.herdr ?? []) };
}
