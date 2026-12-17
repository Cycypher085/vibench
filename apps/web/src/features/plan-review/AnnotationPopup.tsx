import { cn } from 'cn';
import { MessageSquarePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { Review } from '@/lib/plan-review.ts';
import { AnnotationEditor } from './AnnotationEditor.tsx';
import { OpenedAnnotation } from './OpenedAnnotation.tsx';
import type { ReviewActions } from './review-actions.ts';
import { type Draft, NOT_ANNOTATABLE_CLASS, type PlanAnnotator, type Popup } from './use-plan-annotator.ts';

interface AnnotationPopupProps {
  popup: Popup;
  annotator: PlanAnnotator;
  review: Review;
  wide: boolean;
  editable: boolean;
  actions: ReviewActions;
  onCompose: (draft: Draft) => void;
}

/** What opens at a selection or a mark, laid over the plan just under it. */
export function AnnotationPopup(props: AnnotationPopupProps) {
  return (
    <PopupAt popup={props.popup} wide={props.wide}>
      <PopupContent {...props} />
    </PopupAt>
  );
}

/** The editor that opens under a selection or a mark on a wide screen. */
const EDITOR_WIDTH = 416;
/** The button that opens under a selection on a phone. */
const COMPOSE_BUTTON_WIDTH = 96;

function PopupAt({ popup, wide, children }: { popup: Popup; wide: boolean; children: ReactNode }) {
  const { position } = popup;
  const width = wide ? Math.min(EDITOR_WIDTH, position.width) : COMPOSE_BUTTON_WIDTH;
  const left = Math.max(0, Math.min(position.left, position.width - width));
  return (
    <div
      data-annotation-ui
      className={cn(NOT_ANNOTATABLE_CLASS, 'absolute z-20')}
      style={{ top: position.top + (wide ? 8 : 10), left, width: wide ? width : undefined }}
    >
      {children}
    </div>
  );
}

function PopupContent({ popup, annotator, review, wide, editable, actions, onCompose }: AnnotationPopupProps) {
  if (popup.kind === 'draft') {
    if (!wide) {
      return (
        <Button
          type="button"
          size="sm"
          className="h-10 px-3"
          onClick={() => {
            const taken = annotator.takeDraft();
            if (taken) onCompose(taken);
          }}
        >
          <MessageSquarePlus />
          批注
        </Button>
      );
    }
    return (
      <PopupCard>
        <AnnotationEditor
          key={popup.draft.id}
          autoFocus
          saveLabel="保存批注"
          onSave={(comment) => actions.create(popup.draft, comment)}
          onCancel={annotator.dismiss}
        />
      </PopupCard>
    );
  }
  const annotation = review.annotations.find((held) => held.id === popup.id);
  if (!annotation) return null;
  return (
    <PopupCard>
      <OpenedAnnotation
        annotation={annotation}
        editable={editable}
        onSave={(comment) => {
          actions.edit(annotation.id, comment);
          annotator.dismiss();
        }}
        onDelete={() => actions.remove(annotation.id)}
        onClose={annotator.dismiss}
      />
    </PopupCard>
  );
}

/**
 * Flat like everything on the panel, no shadow: a piece of the control desk laid over the paper,
 * desk enamel with a rim, so that it stands apart from the plan under it.
 */
function PopupCard({ children }: { children: ReactNode }) {
  return (
    <div role="dialog" aria-label="批注" className="rounded-lg border border-input bg-desk p-2.5 text-foreground">
      {children}
    </div>
  );
}
