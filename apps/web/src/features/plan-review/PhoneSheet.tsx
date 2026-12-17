import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { type Review, sortAnnotations } from '@/lib/plan-review.ts';
import { AnnotationEditor } from './AnnotationEditor.tsx';
import { AnnotationList, OverallComment, Quote } from './AnnotationList.tsx';
import { OpenedAnnotation } from './OpenedAnnotation.tsx';
import type { ReviewActions } from './review-actions.ts';
import type { Draft } from './use-plan-annotator.ts';

/** What is open in the sheet on a phone. */
export type SheetState = { kind: 'compose'; draft: Draft } | { kind: 'view'; id: string } | { kind: 'list' };

/** On a phone: writing an annotation, one opened from its mark, or the list of all of them. */
export function PhoneSheet({
  sheet,
  review,
  unplaced,
  editable,
  actions,
  onClose,
  onSaved,
}: {
  sheet: SheetState | null;
  review: Review;
  unplaced: ReadonlySet<string>;
  editable: boolean;
  actions: ReviewActions;
  /** `jumpTo`: the annotation to go to once the sheet is away. */
  onClose: (jumpTo?: string) => void;
  onSaved: () => void;
}) {
  // What the sheet showed stays while it slides away.
  const shown = useRef(sheet);
  if (sheet) shown.current = sheet;
  const current = shown.current;
  const opened = current?.kind === 'view' ? review.annotations.find((held) => held.id === current.id) : undefined;
  const number = opened ? sortAnnotations(review.annotations).indexOf(opened) + 1 : 0;

  return (
    <Sheet open={sheet !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        data-annotation-ui
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // The list opens to be read: no keyboard over it.
          if (current?.kind === 'list') event.preventDefault();
        }}
      >
        {current?.kind === 'compose' && (
          <>
            <SheetHeader>
              <SheetTitle>写批注</SheetTitle>
            </SheetHeader>
            <div className="space-y-3 overflow-y-auto px-4 pb-3">
              <Quote lines={4}>{current.draft.quote}</Quote>
              <AnnotationEditor
                key={current.draft.id}
                autoFocus
                saveLabel="保存批注"
                onSave={(comment) => {
                  actions.create(current.draft, comment);
                  onSaved();
                }}
                onCancel={() => onClose()}
              />
            </div>
          </>
        )}
        {current?.kind === 'view' && (
          <>
            <SheetHeader>
              <SheetTitle>{opened ? `第 ${number} 条批注` : '批注'}</SheetTitle>
            </SheetHeader>
            <div className="space-y-3 overflow-y-auto px-4 pb-3">
              {opened ? (
                <>
                  <Quote lines={4}>{opened.quote}</Quote>
                  <OpenedAnnotation
                    annotation={opened}
                    editable={editable}
                    onSave={(comment) => {
                      actions.edit(opened.id, comment);
                      onSaved();
                    }}
                    onDelete={() => {
                      actions.remove(opened.id);
                      onSaved();
                    }}
                    onClose={() => onClose()}
                  />
                </>
              ) : (
                <p className="text-[0.8125rem] text-muted-foreground">这条批注已经删除。</p>
              )}
            </div>
          </>
        )}
        {current?.kind === 'list' && (
          <>
            <SheetHeader className="border-b border-rule">
              <SheetTitle>
                批注 <span className="tabular">{review.annotations.length}</span>
              </SheetTitle>
              <Button type="button" variant="ghost" size="sm" onClick={() => onClose()}>
                关闭
              </Button>
            </SheetHeader>
            <div className="space-y-4 overflow-y-auto px-4 pt-3 pb-3">
              <OverallComment value={review.comment} editable={editable} onChange={actions.comment} />
              <AnnotationList
                annotations={review.annotations}
                unplaced={unplaced}
                editable={editable}
                onJump={(id) => onClose(id)}
                onEdit={actions.edit}
                onDelete={actions.remove}
              />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
