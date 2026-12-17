import { addAnnotation, editAnnotation, removeAnnotation, writeComment } from '@/lib/plan-review.ts';
import type { Draft, PlanAnnotator } from './use-plan-annotator.ts';
import type { ReviewDraft } from './use-review-draft.ts';

export interface ReviewActions {
  create: (draft: Draft, comment: string) => void;
  edit: (id: string, comment: string) => void;
  remove: (id: string) => void;
  comment: (text: string) => void;
}

/**
 * What the user does to the review goes into the draft, and the marks follow. Not a hook: a new
 * object on every render, as it always was.
 */
export function reviewActions(draft: ReviewDraft, annotator: PlanAnnotator): ReviewActions {
  const now = () => new Date().toISOString();
  return {
    create: (made, comment) => draft.change(addAnnotation(draft.review, annotator.commit(made, comment, now()))),
    edit: (id, comment) => draft.change(editAnnotation(draft.review, id, comment, now())),
    remove: (id) => {
      annotator.remove(id);
      draft.change(removeAnnotation(draft.review, id));
    },
    comment: (text) => draft.change(writeComment(draft.review, text)),
  };
}
