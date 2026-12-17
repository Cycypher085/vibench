import { cn } from 'cn';
import { Hourglass } from 'lucide-react';
import { useMemo } from 'react';
import { useDevices, useIssues, useProject } from '@/app/queries.ts';
import { type StripBlock, projectQueue, stripBlocks, stripLabel } from '@/lib/main-branch.ts';
import { QueuePopover } from './QueueCard.tsx';

const BLOCK =
  'inline-grid h-[1.375rem] min-w-8 place-items-center border px-1 font-mono text-[0.6875rem] leading-none font-semibold tabular -ml-px first:ml-0 first:rounded-l-sm last:rounded-r-sm';

const BLOCK_TONE: Record<StripBlock['kind'], string> = {
  hold: 'relative z-[1] border-plate bg-plate text-plate-ink',
  queued: 'border-muted-foreground text-foreground',
  none: 'border-dashed border-muted-foreground font-sans text-muted-foreground',
  more: 'min-w-7 border-input text-muted-foreground',
};

/**
 * The project page's queue strip (Issue #88), beside the issue count on the list and the board: per
 * place, its holders solid, then the issues waiting for it hollow, in order. One button that opens
 * the queue card. The whole project's, whatever the list's search and filters; nothing until the
 * issues are read, nor when nobody holds or waits.
 */
export function QueueStrip({ projectId }: { projectId: string }) {
  const issues = useIssues(projectId).data;
  const project = useProject(projectId).data;
  const devices = useDevices().data;
  const places = useMemo(() => (issues && project ? projectQueue(issues, project) : []), [issues, project]);
  if (!places.length) return null;
  const nameOf = (deviceId: string) => devices?.find((device) => device.id === deviceId)?.name ?? deviceId;
  const multi = places.length > 1;
  return (
    <QueuePopover projectId={projectId}>
      <button
        type="button"
        aria-label={stripLabel(places, nameOf)}
        data-queue-strip
        className="inline-flex min-h-[1.875rem] cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-[3px] border border-transparent px-1.5 py-1 text-left text-xs font-semibold text-muted-foreground transition-colors outline-none hover:border-input hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-secondary"
      >
        <Hourglass aria-hidden className="size-[0.8125rem]" />
        {places.map((place) => (
          <span key={`${place.deviceId} ${place.cwd}`} aria-hidden className="inline-flex items-center gap-1.5">
            {multi && <span className="font-mono text-[0.6875rem] font-normal">{nameOf(place.deviceId)}</span>}
            <span className="inline-flex">
              {stripBlocks(place).map((block) => (
                <span
                  key={block.kind === 'hold' || block.kind === 'queued' ? block.issue.id : block.kind}
                  className={cn(BLOCK, BLOCK_TONE[block.kind])}
                >
                  {block.kind === 'more' ? `+${block.count}` : block.kind === 'none' ? '–' : `#${block.issue.number}`}
                </span>
              ))}
            </span>
          </span>
        ))}
      </button>
    </QueuePopover>
  );
}
