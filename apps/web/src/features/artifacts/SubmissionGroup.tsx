import { cn } from 'cn';
import { Ellipsis, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FileGrid, TILE } from '@/features/files/FileViewer.tsx';
import type { ArtifactSubmission, FileRef, Issue } from '@/lib/api/types.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { issueSessions } from '@/lib/session-state.ts';
import { DeleteBatchConfirm } from './DeleteBatchConfirm.tsx';

/**
 * One artifacts submission of the issue (artifact batches plan「产物区」), 一批 on the page: its
 * name, when it came and the session that submitted it (#n name, as the session list
 * numbers it), then its files as tiles that open in the viewer. `files`: the ones shown, `more` how
 * many are left out, a last tile that opens the rest (`onMore`). `versions`: each file says which
 * version of its artifact it is (the dialog of every submission). `bare`: the name and the files only
 * (the end of a turn, whose session and time are the card's). `removable`: a 「⋯」 at the end of the
 * name's row with 删除这批, confirmed in a sheet of this group's own (so that it works over the dialog
 * of every submission too); never with `bare`. Its region is the submission's name; `data-submission`
 * its id.
 */
export function SubmissionGroup({
  issue,
  submission,
  files = submission.files,
  more = 0,
  onMore,
  versions = false,
  bare = false,
  removable = false,
}: {
  issue: Issue;
  submission: ArtifactSubmission;
  files?: FileRef[];
  more?: number;
  onMore?: () => void;
  versions?: boolean;
  bare?: boolean;
  removable?: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const sessions = issueSessions(issue);
  const index = sessions.findIndex((session) => session.id === submission.sessionId);
  const session = sessions[index];
  const at = submission.submittedAt;
  return (
    <section aria-label={submission.title} data-submission={submission.id} className="scroll-mt-2 space-y-2">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4
            data-submission-title
            tabIndex={-1}
            className="min-w-0 text-[0.9375rem] leading-snug font-bold whitespace-pre-wrap wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {submission.title}
          </h4>
          {bare && (
            <span className="text-[0.8125rem] text-muted-foreground tabular">{submission.files.length} 个文件</span>
          )}
          {removable && !bare && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`「${submission.title}」的更多操作`} className="ml-auto">
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setDeleting(true)}>
                  <Trash2 className="text-muted-foreground" />
                  <span className="font-semibold">删除这批</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {!bare && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-muted-foreground">
            <span className="min-w-0 flex-1">
              交于{' '}
              <time dateTime={at} title={formatFull(at)} className="font-mono text-xs tabular">
                {formatWhen(at)}
              </time>
              {' · '}
              {session ? (
                <span className="font-mono text-xs text-foreground">
                  <span className="tabular opacity-80">#{index + 1}</span> {session.name}
                </span>
              ) : (
                <span className="font-mono text-xs">{submission.sessionId}</span>
              )}
            </span>
          </div>
        )}
      </div>
      <FileGrid
        issueId={issue.id}
        files={files}
        label="产物"
        versions={versions}
        after={
          more > 0 && (
            <button
              type="button"
              onClick={onMore}
              className={cn(TILE, 'h-full min-h-24 items-center justify-center p-2 text-[0.8125rem] font-semibold')}
            >
              {/* One line: the tile lays its children out in a column. */}
              <span>
                还有 <span className="tabular">{more}</span> 个文件
              </span>
            </button>
          )
        }
      />
      {deleting && <DeleteBatchConfirm issue={issue} submission={submission} onClose={() => setDeleting(false)} />}
    </section>
  );
}
