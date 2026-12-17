import { ChevronDown, Info, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { Issue } from '@/lib/api/types.ts';
import { formatFull } from '@/lib/format.ts';
import { madeLabel } from '@/lib/issue-brief.ts';
import { type InfoProps, IssueInfo } from './IssueMeta.tsx';
import { useNow } from './use-now.ts';

// ⓘ in the issue column's header and what it opens (issue header plan「6. Issue 信息」): the same
// Issue 信息 as the column's block, on a desktop as a popover as wide as the column's text, on a
// phone as a bottom sheet.

/**
 * The header with Issue 信息 under it. `children`: the header's contents, ⓘ (`InfoButton`) among
 * them. On a desktop a popover hung from a strip under the header as wide as the column's text
 * (`mx-auto max-w-3xl px-5`, as the blocks: the popover takes `--radix-popper-anchor-width`); on a
 * phone (`phone`: the column narrower than 560px) a bottom sheet. Whether it is open is the
 * header's (`open`), above the choice between the two (R9): it stays open across the breakpoint,
 * and the header's contents are the same elements either way. A link in it to a block of the
 * column closes it, then scrolls there; so does leaving it for something else (`onLeave`). The
 * header it is in is `relative`, for the strip.
 */
export function InfoFrame({
  open,
  onOpenChange,
  phone,
  info,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phone: boolean;
  info: Omit<InfoProps, 'onLeave'>;
  children: ReactNode;
}) {
  const close = () => onOpenChange(false);
  const content = (
    <IssueInfo
      {...info}
      onJump={(target) => {
        close();
        info.onJump(target);
      }}
      onLeave={close}
    />
  );
  return (
    <Popover open={open && !phone} onOpenChange={onOpenChange}>
      {children}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0">
        <div className="mx-auto w-full max-w-3xl px-5">
          <PopoverAnchor className="h-0 w-full" />
        </div>
      </div>
      {!phone && (
        <PopoverContent
          aria-label="Issue 信息"
          data-issue-info="popover"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="max-h-(--radix-popover-content-available-height) w-(--radix-popper-anchor-width) gap-0 overflow-y-auto p-0 px-4 pb-1"
        >
          <p className="pt-2.5 pb-2 text-xs font-bold text-muted-foreground">Issue 信息</p>
          {content}
        </PopoverContent>
      )}
      {phone && (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent data-issue-info="sheet" aria-describedby={undefined}>
            <SheetHeader className="border-b border-panel-edge">
              <Info aria-hidden className="size-4 text-muted-foreground" />
              <SheetTitle>Issue 信息</SheetTitle>
              <SheetClose asChild>
                <Button variant="secondary" size="icon-sm" aria-label="关闭">
                  <X />
                </Button>
              </SheetClose>
            </SheetHeader>
            <div className="min-h-0 overflow-y-auto px-4 pb-4">{content}</div>
          </SheetContent>
        </Sheet>
      )}
    </Popover>
  );
}

/**
 * ⓘ: the info icon and the day the issue was made (今天创建, 11月20日创建; `iconOnly`, only the
 * icon, where the header has no room), the whole time on hover. It opens Issue 信息 (`InfoFrame`,
 * which it must be in).
 */
export function InfoButton({ issue, open, iconOnly = false }: { issue: Issue; open: boolean; iconOnly?: boolean }) {
  const made = madeLabel(issue, useNow());
  return (
    <PopoverTrigger asChild>
      <button
        type="button"
        data-info-button
        aria-label={`Issue 信息：${made}。点开查看`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${formatFull(issue.createdAt)} 创建`}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[3px] px-2 text-[0.8125rem] text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-secondary aria-expanded:text-foreground"
      >
        <Info aria-hidden className="size-4" />
        {!iconOnly && <span className="whitespace-nowrap">{made}</span>}
        <ChevronDown aria-hidden className="size-3.5 opacity-70" />
      </button>
    </PopoverTrigger>
  );
}
