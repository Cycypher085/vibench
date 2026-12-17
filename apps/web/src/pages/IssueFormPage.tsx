import { needsReopen, reopenLabel } from '@/lib/workflow-state.ts';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useState, useSyncExternalStore } from 'react';
import { v1 } from '@/app/paths.ts';
import { useIssue } from '@/app/queries.ts';
import { useHandedOverDraft } from '@/app/use-reload-draft.ts';
import type { Issue } from '@/lib/api/types.ts';
import { readEditor, readIssueText } from '@/lib/form-dock.ts';
import { createDraftHandle } from '@/features/form-dock/draft-handle.ts';
import { dock } from '@/app/runtime.ts';
import { asCurrent, type Crumb, useIssueCrumbs } from '@/components/app-header.tsx';
import { TopBar, Page, ApiFault, CautionBox } from '@/components/panel.tsx';
import { IssueForm, StartedSettings } from '@/features/issue-form/IssueForm.tsx';
import type { QuickNoteState } from '@/features/issue-form/quick-note.ts';

export function IssueFormPage() {
  const { projectId, issueId } = useParams();
  if (issueId) return <EditDraft key={issueId} issueId={issueId} />;
  return <NewIssue projectId={projectId ?? ''} />;
}
/**
 * A new issue's form; brought by the quick sheet's 完整表单, it goes on with the note written there,
 * in its pinned entry (a refresh keeps both). The handle is held as it opened: saving takes the entry
 * out before the page leaves. Another project chosen on it is the same form at that project's
 * address, neither the route nor the form mounted anew.
 */
function NewIssue({ projectId }: { projectId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const noteId = (location.state as Partial<QuickNoteState> | null)?.quickNote;
  const [opened] = useState(projectId);
  const [note] = useState(() => {
    const entry = dock.get().entries.find((item) => item.id === noteId && item.view === 'form' && !item.issueId);
    return entry && dock.handle(entry.id);
  });
  const moveTo = (next: string) =>
    void navigate(v1.newIssue(next), { replace: true, state: location.state, preventScrollReset: true });
  if (!note) return <IssueForm projectId={projectId} current={opened} onProjectChange={moveTo} />;
  return <IssueForm projectId={projectId} handle={note} fromQuick current={opened} onProjectChange={moveTo} />;
}
function EditDraft({ issueId }: { issueId: string }) {
  const issue = useIssue(issueId);
  const trail = useIssueCrumbs(issueId);
  if (issue.error && !issue.data) return <><TopBar crumbs={asCurrent(trail)} phoneTitle /><Page><ApiFault error={issue.error} title="读不到这个 Issue" /></Page></>;
  if (!issue.data) return <TopBar crumbs={asCurrent(trail)} phoneTitle />;
  return <ReadyEditor issue={issue.data} trail={trail} />;
}

// Handover is read on mount only. Wait for the detail before deciding which editor to restore.
function ReadyEditor({ issue, trail }: { issue: Issue; trail: Crumb[] }) {
  const issueId = issue.id;
  const docked = useSyncExternalStore(dock.watch, dock.get).entries.find(entry => entry.issueId === issueId && entry.view === 'form');
  const kept = useHandedOverDraft(
    'issue-form:' + issueId,
    value => readEditor(value) ?? readIssueText(value, issue),
    !docked,
  );
  const [restored] = useState(() => kept && createDraftHandle(kept));
  const handle = docked ? dock.handle(docked.id) : restored;
  // A push can change which editor a new visit would open. Keep the mounted editor and its input.
  const [opened, setOpened] = useState<'issue' | 'settings'>();
  if (!opened && !handle && needsReopen(issue))
    return <><TopBar crumbs={[...trail, { label: '修改' }]} phoneTitle /><Page>
      <CautionBox>请先<Link className="underline" to={v1.issue(issueId)}>{reopenLabel(issue)}</Link>，再修改。</CautionBox>
    </Page></>;
  const body = opened ?? handle?.get().body ?? (issue.run.status === 'draft' ? 'issue' : 'settings');
  if (!opened) setOpened(body);
  if (body === 'settings') return <StartedSettings key={issueId} issue={issue} handle={handle} crumbs={[...trail, { label: '设置' }]} />;
  return <IssueForm key={issueId} projectId={issue.projectId} draft={issue} handle={handle} crumbs={[...trail, { label: '修改' }]} />;
}
