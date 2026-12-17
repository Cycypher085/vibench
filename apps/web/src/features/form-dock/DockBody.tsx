import { useRef } from 'react';
import { EntryMemoryOff } from '@/app/entry-memory.ts';
import { useIssue } from '@/app/queries.ts';
import { dock, sync } from '@/app/runtime.ts';
import { IssueUnread } from '@/features/issue/issue-page.tsx';
import { MainSessionBar } from '@/features/issue/MainSessionBar.tsx';
import { useNarrowIssueFrame } from '@/features/issue/use-issue-page-frame.ts';
import { IssueColumn } from '@/features/workbench/IssueColumn.tsx';
import { WorkbenchContext } from '@/features/workbench/workbench-context.ts';
import { IssueForm, StartedSettings } from '@/features/issue-form/IssueForm.tsx';
import type { DockEntry } from '@/lib/form-dock.ts';
import type { Issue } from '@/lib/api/types.ts';

export default function DockBody({ entry }: { entry: DockEntry }) {
  const issue = useIssue(entry.issueId ?? '');
  if (entry.issueId && !issue.data)
    return <IssueUnread error={issue.error ?? undefined} onRetry={() => void issue.refetch()} />;
  if (entry.view === 'detail') return issue.data ? <Detail issue={issue.data} entry={entry} /> : <IssueUnread />;
  const handle = dock.handle(entry.id);
  if (!handle) return <IssueUnread />;
  // Opened by the ＋ in the top bar: the title field, also when the form is first loaded after the window opened.
  const focus = dock.get().focus;
  return entry.form?.body === 'settings' && issue.data ? (
    <StartedSettings issue={issue.data} handle={handle} place="window" />
  ) : (
    <IssueForm
      key={entry.issueId ?? entry.id}
      projectId={entry.projectId}
      draft={issue.data}
      handle={handle}
      place="window"
      focusTitle={focus?.target === 'field' && focus.id === entry.id}
    />
  );
}
function Detail({ issue, entry }: { issue: Issue; entry: DockEntry }) {
  const root = useRef<HTMLDivElement>(null);
  const frame = useNarrowIssueFrame(issue, () => dock.toForm(entry.id, sync.freshIssue(issue)), root);
  return (
    // The window's title names the issue.
    <WorkbenchContext value={{ ...frame, titled: true }}>
      {/* The window stays mounted across pages, so it keeps its own state; and the same issue on the page has its entry's. */}
      <EntryMemoryOff>
        <div ref={root} className="flex min-h-0 flex-1 flex-col">
          <IssueColumn issue={issue} />
        </div>
        <MainSessionBar issue={issue} />
      </EntryMemoryOff>
    </WorkbenchContext>
  );
}
