import { Button } from '@/components/ui/button';
import type { Annotation } from '@/lib/api/types.ts';
import { AnnotationEditor } from './AnnotationEditor.tsx';
import { Comment } from './AnnotationList.tsx';

/** An annotation opened from its mark: changed or deleted while the plan waits, read afterwards. */
export function OpenedAnnotation({
  annotation,
  editable,
  onSave,
  onDelete,
  onClose,
}: {
  annotation: Annotation;
  editable: boolean;
  onSave: (comment: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  if (editable) {
    return (
      <AnnotationEditor
        key={annotation.id}
        initial={annotation.comment}
        onSave={onSave}
        onCancel={onClose}
        onDelete={onDelete}
      />
    );
  }
  return (
    <div className="space-y-2">
      <Comment>{annotation.comment}</Comment>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}
