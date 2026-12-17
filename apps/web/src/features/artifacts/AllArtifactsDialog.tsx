import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import type { ArtifactSubmission, Issue } from '@/lib/api/types.ts';
import { SubmissionGroup } from './SubmissionGroup.tsx';

/**
 * Every artifacts submission of the issue and every file of each (artifact batches plan「弹窗」),
 * newest first, each file with its size and which version of its artifact it is; a file opens in the
 * viewer, over this. Over the page, filling a phone's screen. Opened from a submission's 还有 N 个文件
 * (`at`, its id), it starts at that submission, its name focused; from 全部产物, at the top.
 */
export function AllArtifactsDialog({
  issue,
  submissions,
  at,
  onClose,
}: {
  issue: Issue;
  submissions: ArtifactSubmission[];
  at?: string;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Radix gives the focus back to a Dialog.Trigger; there is none, so it goes back to what opened the dialog.
  const opener = useRef(document.activeElement);
  const files = submissions.reduce((count, submission) => count + submission.files.length, 0);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[oklch(0.15_0.02_220/0.6)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          ref={panel}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const target = at
              ? [...(body.current?.querySelectorAll<HTMLElement>('[data-submission]') ?? [])].find(
                  (group) => group.dataset.submission === at,
                )
              : undefined;
            if (!target) return panel.current?.focus();
            target.scrollIntoView({ block: 'start' });
            target.querySelector<HTMLElement>('[data-submission-title]')?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }}
          className="fixed inset-0 z-50 mx-auto flex max-w-4xl flex-col overflow-hidden bg-card text-card-foreground outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:inset-8 sm:rounded-lg sm:border sm:border-panel-edge"
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-panel-edge py-1.5 pr-1.5 pl-4 pt-[max(0.375rem,env(safe-area-inset-top))]">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[0.9375rem] font-bold">全部产物</Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground tabular">
                共 {submissions.length} 批，{files} 个文件，最新的在前
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div
            ref={body}
            className="min-h-0 flex-1 divide-y divide-rule overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)] sm:px-5"
          >
            {submissions.map((submission) => (
              <div key={submission.id} className="py-4">
                <SubmissionGroup issue={issue} submission={submission} versions removable />
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
