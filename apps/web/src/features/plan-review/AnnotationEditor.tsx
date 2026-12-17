import { cn } from 'cn';
import { type KeyboardEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { commentProblem } from '@/lib/plan-review.ts';

/**
 * Where a comment on a stretch of the plan is written: a field and its buttons. The comment is
 * kept exactly as typed; one that is empty, only whitespace or too long cannot be saved, and the
 * field says why once there is something in it. ⌘/Ctrl+Enter saves, Escape cancels.
 */
export function AnnotationEditor({
  initial = '',
  saveLabel = '保存',
  autoFocus = false,
  onSave,
  onCancel,
  onDelete,
  className,
}: {
  initial?: string;
  saveLabel?: string;
  autoFocus?: boolean;
  onSave: (comment: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
  className?: string;
}) {
  const [text, setText] = useState(initial);
  const problem = commentProblem(text);
  const hintId = useId();
  const shownProblem = text === '' ? undefined : problem;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!problem) onSave(text);
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      <Textarea
        aria-label="批注"
        aria-invalid={shownProblem ? true : undefined}
        aria-describedby={shownProblem ? hintId : undefined}
        autoFocus={autoFocus}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="写下你对这段的意见，原样发给 Agent"
        className="max-h-[40dvh] min-h-20"
      />
      {shownProblem && (
        <p id={hintId} className="text-[0.8125rem] leading-relaxed text-danger-ink">
          {shownProblem}
        </p>
      )}
      <div className="flex items-center gap-2">
        {onDelete && (
          <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onDelete}>
            删除
          </Button>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          取消
        </Button>
        <Button type="button" size="sm" disabled={problem !== undefined} onClick={() => onSave(text)}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
