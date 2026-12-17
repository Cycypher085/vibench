import { cn } from 'cn';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Annotation } from '@/lib/api/types.ts';
import { type Review, sortAnnotations } from '@/lib/plan-review.ts';
import { AnnotationEditor } from './AnnotationEditor.tsx';
import type { ReviewActions } from './review-actions.ts';

/**
 * A quote of the plan as the list shows it: set small in faded ink behind the mark's colour, at
 * most `lines` lines. A quote across two list items keeps its line break.
 */
export function Quote({ children, lines = 2, className }: { children: string; lines?: 2 | 4; className?: string }) {
  return (
    <blockquote
      className={cn(
        'border-l-2 border-ring pl-2 text-[0.8125rem] leading-relaxed break-words whitespace-pre-line text-muted-foreground',
        lines === 2 ? 'line-clamp-2' : 'line-clamp-4',
        className,
      )}
    >
      {children}
    </blockquote>
  );
}

/** What the user wrote, exactly as written. */
export function Comment({ children, className }: { children: string; className?: string }) {
  return (
    <p className={cn('text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap', className)}>{children}</p>
  );
}

/**
 * The annotations in the order of the text: each a quote (tapping it goes to its place in the
 * plan) and the comment, which can be changed or deleted while the plan waits. An annotation whose
 * quote the plan no longer has cannot be gone to, and says so.
 */
export function AnnotationList({
  annotations,
  unplaced,
  editable,
  onJump,
  onEdit,
  onDelete,
}: {
  annotations: Annotation[];
  unplaced: ReadonlySet<string>;
  editable: boolean;
  onJump: (id: string) => void;
  onEdit: (id: string, comment: string) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<string | undefined>();
  if (annotations.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-input px-3 py-4 text-[0.8125rem] leading-relaxed text-muted-foreground">
        {editable ? '还没有批注。选中正文里的一段文字，就能写批注。' : '没有批注。'}
      </p>
    );
  }
  return (
    <ol className="divide-y divide-rule border-y border-rule" aria-label="批注">
      {sortAnnotations(annotations).map((annotation, index) => {
        const lost = unplaced.has(annotation.id);
        return (
          <li key={annotation.id} className="py-3" data-annotation-id={annotation.id}>
            <div className="flex items-start gap-2">
              <span className="mt-0.5 grid h-5 min-w-5 shrink-0 place-items-center rounded-sm bg-plate px-1 text-xs leading-none font-bold text-plate-ink tabular">
                {index + 1}
              </span>
              <button
                type="button"
                disabled={lost}
                onClick={() => onJump(annotation.id)}
                aria-label={
                  lost ? `第 ${index + 1} 条批注的引用，正文里找不到` : `到正文里第 ${index + 1} 条批注的位置`
                }
                className="-my-1 min-w-0 flex-1 rounded-sm py-1 text-left transition-colors outline-none enabled:hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                <Quote>{annotation.quote}</Quote>
              </button>
            </div>
            {lost && (
              <p className="mt-1.5 ml-7 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed text-caution-ink">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                正文里找不到这段文字，没有标记；这条批注照样会发出。
              </p>
            )}
            <div className="mt-2 ml-7">
              {editing === annotation.id ? (
                <AnnotationEditor
                  initial={annotation.comment}
                  autoFocus
                  onSave={(comment) => {
                    setEditing(undefined);
                    onEdit(annotation.id, comment);
                  }}
                  onCancel={() => setEditing(undefined)}
                />
              ) : (
                <>
                  <Comment>{annotation.comment}</Comment>
                  {editable && (
                    <div className="mt-1 -ml-2 flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground"
                        aria-label={`修改第 ${index + 1} 条批注`}
                        onClick={() => setEditing(annotation.id)}
                      >
                        修改
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground"
                        aria-label={`删除第 ${index + 1} 条批注`}
                        onClick={() => onDelete(annotation.id)}
                      >
                        删除
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The comment on the plan as a whole: optional, sent before the annotations. */
export function OverallComment({
  value,
  editable,
  onChange,
}: {
  value: string;
  editable: boolean;
  onChange: (text: string) => void;
}) {
  if (!editable) {
    if (value === '') return null;
    return (
      <section className="space-y-1.5">
        <h2 className="text-xs font-bold text-muted-foreground">整体意见</h2>
        <Comment className="rounded-sm bg-secondary px-2 py-1.5">{value}</Comment>
      </section>
    );
  }
  return (
    <section className="space-y-1.5">
      <label htmlFor="plan-overall-comment" className="flex items-baseline gap-2 text-xs font-bold">
        整体意见
        <span className="font-normal text-muted-foreground">可不填，发出时放在逐条批注之前</span>
      </label>
      <textarea
        id="plan-overall-comment"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="对整个 plan 的意见，原样发给 Agent"
        className="flex field-sizing-content max-h-[40dvh] min-h-20 w-full rounded-md border border-input bg-card px-3 py-2.5 text-base leading-relaxed text-card-foreground shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
      />
    </section>
  );
}

/** The annotations beside the plan, or in the phone's list: numbered in the order of the text. */
export function AnnotationPanel({
  review,
  unplaced,
  editable,
  onJump,
  actions,
}: {
  review: Review;
  unplaced: ReadonlySet<string>;
  editable: boolean;
  onJump: (id: string) => void;
  actions: ReviewActions;
}) {
  return (
    <section className="space-y-2" aria-label="批注列表">
      <h2 className="text-xs font-bold text-muted-foreground">
        批注 <span className="tabular">{review.annotations.length}</span>
      </h2>
      <AnnotationList
        annotations={review.annotations}
        unplaced={unplaced}
        editable={editable}
        onJump={onJump}
        onEdit={actions.edit}
        onDelete={actions.remove}
      />
    </section>
  );
}
