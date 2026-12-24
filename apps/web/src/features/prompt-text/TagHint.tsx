import { X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { COPY_FAILED, copyText } from '@/lib/copy-text.ts';
import { tagStats } from '@/lib/prompt-draft.ts';

// What pressing a variable's tag shows (Issue #100): its name, how many times the prompt has it,
// what it is (the prompts page's description), and in a dialog the value it was filled in with, its
// length, 展开改写 and 复制值. Next to the tag on a wide dialog; on a narrow one (a phone, under
// 480px) along the dialog's bottom, so it does not cover the line being read. Esc, a press elsewhere
// or × closes it.

/** Narrower than this, the hint sits along the bottom. */
const DOCKED_BELOW = 480;

export interface TagHintProps {
  name: string;
  /** What the variable is; empty when the prompt has no word on it. */
  description: string;
  count: number;
  /** Where the prompt is: 「这条提示词」 in a dialog, 「这份模板」 on the prompts page. */
  where: string;
  /** In a dialog: the value it was filled in with. */
  value?: string;
  anchor: HTMLElement;
  /** How wide the dialog is: under 480px the hint docks at the bottom. */
  width: number;
  onExpand?: () => void;
  onClose: () => void;
}

export function TagHint(props: TagHintProps) {
  const { anchor, width, onClose } = props;
  if (width < DOCKED_BELOW) return <DockedHint {...props} />;
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={{ current: anchor }} />
      <PopoverContent
        align="start"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          // Pressing the same tag again closes it by itself; let that press do it.
          if (anchor.contains(event.target as Node)) event.preventDefault();
        }}
        aria-label={`变量 ${props.name}`}
        className="w-[min(24rem,calc(100vw-2rem))] gap-2 px-3 py-2.5 text-[0.8125rem] leading-relaxed"
      >
        <HintBody {...props} />
      </PopoverContent>
    </Popover>
  );
}

/** Along the dialog's bottom: a panel of the sheet's width, Esc closing it as the popover does. */
function DockedHint(props: TagHintProps) {
  const { onClose } = props;
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-label={`变量 ${props.name}`}
      className="fixed inset-x-0 bottom-0 z-50 flex max-h-[60dvh] flex-col gap-2 overflow-y-auto border-t border-panel-edge bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[0.8125rem] leading-relaxed text-popover-foreground"
    >
      <HintBody {...props} />
    </div>
  );
}

function HintBody({ name, description, count, where, value, onExpand, onClose }: TagHintProps) {
  const [copied, setCopied] = useState<string>();
  const stats = value === undefined ? null : tagStats(value);
  const copy = () => {
    if (value === undefined) return;
    void copyText(value).then(
      () => setCopied('已复制'),
      () => setCopied(COPY_FAILED),
    );
  };
  return (
    <>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1">
          <code className="font-mono text-[0.875rem] font-bold">{name}</code>
          <span className="text-muted-foreground">
            {' '}
            · {where}里出现 {count} 次
          </span>
        </p>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="-mt-0.5 -mr-1 rounded-sm p-1 text-muted-foreground hover:bg-accent"
        >
          <X className="size-4" />
        </button>
      </div>
      {description && <p>{description}</p>}
      {value !== undefined && (
        <Section title="代入的值">
          {value === '' ? (
            <p className="text-muted-foreground">空：发出去时这里什么都没有</p>
          ) : (
            <>
              <pre className="max-h-[calc(6lh+1rem)] overflow-auto rounded-sm border border-input bg-secondary px-2 py-1.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                {value}
              </pre>
              <p className="mt-1 text-muted-foreground tabular-nums">
                {stats!.chars} 字 · {stats!.lines} 行
              </p>
            </>
          )}
        </Section>
      )}
      {onExpand && (
        <div className="flex gap-2 pt-0.5">
          <Button type="button" size="sm" onClick={onExpand}>
            {value === '' ? '展开，在这里写' : '展开改写'}
          </Button>
          {value !== '' && value !== undefined && (
            <Button type="button" size="sm" variant="secondary" onClick={copy}>
              {copied ?? '复制值'}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}
