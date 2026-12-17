import { GitMerge } from 'lucide-react';
import { useDevices } from '@/app/queries.ts';
import { Button } from '@/components/ui/button';
import type { Issue } from '@/lib/api/types.ts';
import { agentWorking } from '@/lib/session-state.ts';
import { mergeBlock, worktreeOf } from '@/lib/worktree.ts';

/** Why the Merge button cannot be pressed now (`mergeBlock`), the master's state read from the devices. */
export function useMergeBlock(issue: Issue): string | undefined {
  const devices = useDevices();
  const master = devices.data?.find((device) => device.id === worktreeOf(issue)?.deviceId);
  return mergeBlock(issue, master?.online);
}

/**
 * Merge (To Merge plan「Merge 按钮和合并弹层」), on 待你处理 and the home page's row: opens the merge
 * dialog (`onMerge`), 打断并合并 while the agent works. Held back while `blocked`; the card says why.
 */
export function MergeButton({
  issue,
  blocked,
  onMerge,
  variant = 'default',
  size,
}: {
  issue: Issue;
  blocked: string | undefined;
  onMerge: () => void;
  variant?: 'default' | 'secondary';
  size?: 'sm';
}) {
  return (
    <Button variant={variant} size={size} onClick={onMerge} disabled={blocked !== undefined}>
      <GitMerge />
      {agentWorking(issue) ? '打断并合并' : 'Merge'}
    </Button>
  );
}
