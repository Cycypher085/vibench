import { Package } from 'lucide-react';
import { useState } from 'react';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { IssueSection } from '@/features/workbench/IssueSection.tsx';
import type { Issue } from '@/lib/api/types.ts';
import { visibleSubmissions } from '@/lib/artifact-submissions.ts';
import { blockNotes } from '@/lib/issue-blocks.ts';
import { AllArtifactsDialog } from './AllArtifactsDialog.tsx';
import { SubmissionGroup } from './SubmissionGroup.tsx';
import { useArtifactSubmissions } from './use-artifact-submissions.ts';

/**
 * 产物, a block of the issue column after the worktree and before the verification record (artifact
 * batches plan「产物区」): the artifacts submissions of the issue's sessions, each 一批 on the page,
 * newest first. The latest three, each with its files, up to four (three and 还有 N 个文件 past that);
 * past three, 全部产物（共 N 批） at its foot. Both open the dialog of every artifacts submission
 * (`AllArtifactsDialog`), 还有 N 个文件 at its own. An issue without an artifacts submission has no
 * block, and reads nothing for it.
 */
export function ArtifactsSection({ issue }: { issue: Issue }) {
  const { submissions, loading, error, retry } = useArtifactSubmissions(issue);
  // The dialog, open at a submission (its id) or at the top.
  const [opened, setOpened] = useState<{ at?: string }>();
  if (!loading && !error && submissions.length === 0) return null;
  const shown = visibleSubmissions(submissions);
  return (
    <IssueSection
      id="artifacts"
      title="产物"
      mark={<Package />}
      note={submissions.length > 0 && <span className="tabular">共 {submissions.length} 批</span>}
      block={{ key: 'artifacts', note: submissions.length > 0 ? blockNotes.batches(submissions.length) : undefined }}
    >
      {error && (
        <div className="mb-4">
          <ApiFault error={error} title="读不到一部分产物">
            <Button variant="secondary" onClick={retry}>
              再试一次
            </Button>
          </ApiFault>
        </div>
      )}
      {loading ? (
        <div aria-label="读取中" className="h-40 animate-pulse rounded-lg bg-muted" />
      ) : (
        <div className="divide-y divide-rule">
          {shown.groups.map(({ submission, files, more }) => (
            <div key={submission.id} className="py-4 first:pt-0 last:pb-0">
              <SubmissionGroup
                issue={issue}
                submission={submission}
                files={files}
                more={more}
                onMore={() => setOpened({ at: submission.id })}
                removable
              />
            </div>
          ))}
        </div>
      )}
      {!loading && shown.hidden > 0 && (
        <div className="mt-4 border-t border-rule pt-3">
          <Button variant="secondary" size="sm" onClick={() => setOpened({})}>
            全部产物（共 <span className="tabular">{shown.total}</span> 批）
          </Button>
        </div>
      )}
      {opened && (
        <AllArtifactsDialog
          issue={issue}
          submissions={submissions}
          at={opened.at}
          onClose={() => setOpened(undefined)}
        />
      )}
    </IssueSection>
  );
}
