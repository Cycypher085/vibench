import { useMutation } from '@tanstack/react-query';
import { useIssueItems } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { ArtifactSubmission, Issue } from '@/lib/api/types.ts';
import { batchRemoval } from '@/lib/artifact-submissions.ts';

/**
 * Deleting a batch of artifacts the agent submitted, confirmed in a sheet from the foot
 * (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md): its name and how many files, the
 * artifacts that leave the block with it (`batchRemoval`, from the issue's items), the others falling
 * back to their latest version left. A refusal or a failure says why in the sheet. Deleted, the batch
 * leaves the submissions and what it brought the items at once; the pushes do the same elsewhere.
 */
export function DeleteBatchConfirm({
  issue,
  submission,
  onClose,
}: {
  issue: Issue;
  submission: ArtifactSubmission;
  onClose: () => void;
}) {
  const items = useIssueItems(issue.id);
  const outcome = batchRemoval(submission, items.data);
  const removal = useMutation({
    mutationFn: () => api.deleteArtifacts(issue.id, submission.id),
    onSuccess: ({ issue: updated, deleted }) => {
      sync.dropSubmission(issue.id, submission.id);
      sync.applyRemoval(issue.id, deleted);
      sync.storeIssue(updated);
      onClose();
    },
  });
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !removal.isPending) onClose();
      }}
    >
      <SheetContent
        onEscapeKeyDown={(e) => {
          if (removal.isPending) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (removal.isPending) e.preventDefault();
        }}
      >
        <SheetHeader>
          <SheetTitle>删除这批产物？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pt-1 pb-5">
          <p className="text-sm leading-relaxed">
            <span className="font-semibold whitespace-pre-wrap wrap-anywhere">「{submission.title}」</span>
            <span className="tabular">，{submission.files.length} 个文件</span>
          </p>
          {outcome && outcome.gone.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-sm leading-relaxed">删除后这些产物从产物区整个消失，它们只有这一批交过的版本：</p>
              <ul aria-label="会整个消失的产物" className="space-y-0.5">
                {outcome.gone.map((name) => (
                  <li key={name} className="font-mono text-xs break-all">
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {outcome && outcome.kept.length > 0 && (
            <p className="text-sm leading-relaxed">
              {outcome.gone.length > 0 ? '其余' : '这批里的'}产物退回它们剩下的最新一版：
              <span className="font-mono text-xs break-all">{outcome.kept.join('、')}</span>
            </p>
          )}
          <SheetDescription>设备上的文件、代码和会话都不动，删除后不能恢复。</SheetDescription>
          {removal.error && <ApiFault title="没有删除" error={removal.error} />}
          <div className="flex flex-wrap gap-2">
            <Button disabled={removal.isPending} onClick={() => removal.mutate()}>
              {removal.isPending ? '删除中…' : '删除这批'}
            </Button>
            <Button variant="ghost" disabled={removal.isPending} onClick={onClose}>
              先不
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
