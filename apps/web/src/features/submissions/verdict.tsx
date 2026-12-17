import { cn } from 'cn';
import { VERDICT_NAMES } from '@/lib/labels.ts';
import { type SignalSlot, slotClass, VERDICT_SLOT } from '@/lib/signal-scheme.ts';

const SIGNALLED = { rim: 'border-s-edge', band: 'bg-s-lamp', ink: 'text-s-ink' };

/**
 * A verification session's verdict (M3「验收记录」): how it is read aloud (a row of the session list
 * says none yet too; the names are lib/labels.ts's VERDICT_NAMES), and the tag's rim, the band along
 * its foot and its lettering in the verdict's slot (passed, did not pass, waiting on you), dashed a
 * verdict the web does not know. The band carries no lettering (DESIGN「The Red Is Danger Rule」).
 */
export const VERDICT: Record<string, { slot?: SignalSlot; rim: string; band: string; ink: string; label: string; short: string }> = {
  pass: { slot: VERDICT_SLOT.pass, ...SIGNALLED, ...VERDICT_NAMES.pass },
  fail: { slot: VERDICT_SLOT.fail, ...SIGNALLED, ...VERDICT_NAMES.fail },
  needs_user: { slot: VERDICT_SLOT.needs_user, ...SIGNALLED, ...VERDICT_NAMES.needs_user },
  none: { rim: '', band: 'bg-track/70', ink: '', ...VERDICT_NAMES.none },
  unknown: { rim: 'border-dashed', band: 'bg-muted-foreground/40', ink: '', ...VERDICT_NAMES.unknown },
};

/** A verdict that is only a record (`past`): no signal colour, its band as none's. */
const QUIET = { slot: undefined, rim: '', band: VERDICT.none!.band, ink: '' };

/**
 * A verdict submitted, as a small tag beside what it is the verdict of: the state of its row in the
 * session list, the session card, the session pane's report and the verification record. One the web does not know shows as it came.
 * `past`: a 待你确认 the issue no longer waits for (pastNeedsUser), its words as they were, grey.
 */
export function VerdictTag({ verdict, past = false, className }: { verdict: string; past?: boolean; className?: string }) {
  const kind = verdict === 'pass' || verdict === 'fail' || verdict === 'needs_user' ? verdict : 'unknown';
  const looks = past ? { ...VERDICT[kind]!, ...QUIET } : VERDICT[kind]!;
  return (
    <span
      data-verdict={kind}
      data-past={past || undefined}
      aria-label={looks.label}
      className={cn(
        'relative inline-flex h-6 shrink-0 items-center rounded-sm border border-input bg-card px-2 pb-[3px] text-xs leading-none font-bold whitespace-nowrap',
        looks.slot && slotClass(looks.slot),
        looks.rim,
        looks.ink,
        className,
      )}
    >
      {kind === 'unknown' ? verdict : looks.short}
      <span aria-hidden data-verdict-band className={cn('absolute inset-x-0 bottom-0 h-[3px]', looks.band)} />
    </span>
  );
}
