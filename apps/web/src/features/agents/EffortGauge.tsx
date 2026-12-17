import { cn } from 'cn';
import { effortLevel } from '@/lib/agent-picker.ts';

/** The bars' heights, lowest effort first: in the list, and smaller on the picker's cards (`compact`). */
const BARS = [3, 5, 7, 9, 11];
const COMPACT_BARS = [2, 4, 6, 8, 10];

/**
 * An effort as five bars rising left to right, as many lit as the effort is high (low one, max
 * five): square, never round. Nothing for no effort or one it does not know, the word beside it
 * says it. For the eye only: the word beside it is what is read out. `missing`: the model is not on
 * the device, so the lit bars fade with its name. `compact`, on the picker's cards: smaller bars
 * (as wide as `cardWidth` counts them), and the unlit ones in the edge's ink, which still shows on a
 * chosen card's accent ground where the rule's does not.
 */
export function EffortGauge({
  effort,
  missing = false,
  compact = false,
}: {
  effort: string | null | undefined;
  missing?: boolean;
  compact?: boolean;
}) {
  const level = effortLevel(effort);
  if (!level) return null;
  return (
    <span
      aria-hidden
      data-effort-gauge={level}
      className={cn('inline-flex shrink-0 items-end', compact ? 'h-[10px] gap-[1.5px]' : 'h-[11px] gap-0.5')}
    >
      {(compact ? COMPACT_BARS : BARS).map((height, index) => (
        <i
          key={height}
          className={cn(
            'block w-[3px]',
            index < level ? (missing ? 'bg-input' : 'bg-muted-foreground') : compact ? 'bg-input/45' : 'bg-rule',
          )}
          style={{ height }}
        />
      ))}
    </span>
  );
}
