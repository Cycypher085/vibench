import { cn } from 'cn';
import { Maximize2 } from 'lucide-react';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Button } from '@/components/ui/button';
import type { EmbedView } from '@/lib/embed-viewport.ts';

// What both shapes of an embedded preview are built of (ArtifactEmbed.tsx: the desktop's viewport,
// EmbedViewport.tsx, and the phone's thumbnail): the card with its head row, the box the content is
// seen in, the content placed in it by one transform, and the buttons at the card's corner.

/**
 * The preview's card: a head row (what is shown, `head`; its buttons at the right corner, `tools`)
 * over whatever `children` are (the box, or a line saying why there is none). `active`: the reader
 * is working in it, and its rim says so.
 */
export function EmbedFrame({
  ref,
  head,
  tools,
  active = false,
  className,
  children,
  ...rest
}: {
  head: ReactNode;
  tools: ReactNode;
  active?: boolean;
} & ComponentProps<'div'>) {
  return (
    <div
      ref={ref}
      {...rest}
      data-embed-frame
      data-embed-active={active || undefined}
      className={cn(
        'overflow-hidden rounded-lg border bg-card text-left select-none',
        active ? 'border-ring ring-1 ring-ring' : 'border-input',
        className,
      )}
    >
      <div className="flex min-h-9 items-center gap-1 border-b border-input bg-secondary py-0.5 pr-0.5 pl-2.5">
        <div className="min-w-0 flex-1">{head}</div>
        <div className="flex shrink-0 items-center">{tools}</div>
      </div>
      {children}
    </div>
  );
}

/** The box the content is seen in: as wide as the card, `height` high, nothing of the content past its edges. */
export function EmbedBox({
  ref,
  height,
  className,
  children,
  ...rest
}: { ref: Ref<HTMLDivElement>; height: number } & ComponentProps<'div'>) {
  return (
    <div
      ref={ref}
      {...rest}
      data-embed-box
      style={{ height }}
      className={cn('relative overflow-hidden bg-secondary', className)}
    >
      {children}
    </div>
  );
}

/**
 * The content in the box, at its own size, placed by `view` (lib/embed-viewport.ts): moved and
 * scaled about its top left corner. It takes no pointer: whatever lies over it does.
 */
export function EmbedStage({ view, children }: { view: EmbedView; children: ReactNode }) {
  return (
    <div
      data-embed-stage
      data-embed-scale={view.s}
      style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
      className="pointer-events-none absolute top-0 left-0 origin-top-left"
    >
      {children}
    </div>
  );
}

/** One of the buttons at the card's corner: an icon, its name read out and shown on hover. */
export function EmbedTool({
  label,
  hint = label,
  ...rest
}: { label: string; hint?: string } & Omit<ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return <Button {...rest} variant="ghost" size="icon-sm" aria-label={label} title={hint} />;
}

/** 放大查看: the viewer, at the version the preview shows. */
export function OpenTool({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <EmbedTool label={`放大查看 ${name}`} hint="放大查看" onClick={onOpen}>
      <Maximize2 />
    </EmbedTool>
  );
}
