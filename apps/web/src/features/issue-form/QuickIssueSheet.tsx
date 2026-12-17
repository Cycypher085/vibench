import { useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useProject } from '@/app/queries.ts';
import { dock } from '@/app/runtime.ts';
import { indicationOf } from '@/components/issue-state.tsx';
import { IssueNumber } from '@/components/issue-number.tsx';
import { Lamp } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { Issue } from '@/lib/api/types.ts';
import { isRewritten } from '@/lib/form-dock.ts';
import { initialSessionLabel } from '@/lib/initial-session.ts';
import { issueStatusLabel } from '@/lib/labels.ts';
import { IssueForm } from './IssueForm.tsx';
import { ProjectPicker } from './ProjectPicker.tsx';
import { freshNote, quickNote, type QuickNoteState } from './quick-note.ts';
import { displayStatus } from '@/lib/workflow-state.ts';

/** Whether the note was written in before this opening: the sheet says it goes on with it. */
function writtenBefore(entryId: string): boolean {
  const form = dock.get().entries.find((entry) => entry.id === entryId)?.form;
  return Boolean(form && isRewritten(form));
}

/**
 * The quick sheet the ＋ in the top bar opens below 1024px: the title, the description and the files
 * of a new issue, the rest as the last new issue chose, said in a line. Its project is chosen on the
 * title line, `projectId` first (`current`: the page's project, marked in the list). It only saves a
 * draft, then says so in place: 完成 closes it on the page it was opened over, 打开 goes to the
 * issue. 完整表单 carries what is written to the new issue page. What is written lives in a pinned
 * entry (`entryId`): closed unsaved it waits for the next ＋ in the project, closed empty it goes.
 * While saving it cannot be closed.
 */
export function QuickIssueSheet({
  entryId,
  projectId: opened,
  current,
}: {
  entryId: string;
  projectId: string;
  current?: string;
}) {
  const navigate = useNavigate();
  const [projectId, setProjectId] = useState(opened);
  const project = useProject(projectId).data;
  const busy = useSyncExternalStore(dock.watch, () => dock.get().busy);
  const [open, setOpen] = useState(true);
  const [note, setNote] = useState(() => ({
    id: entryId,
    handle: dock.handle(entryId),
    resumed: writtenBefore(entryId),
  }));
  const [saved, setSaved] = useState<Issue | null>(null);

  // Nothing written yet: the other project's own note, if it has one, takes its place. Written: this
  // note goes along, the other project's waits for the ＋ after it. The focus stays in its field.
  const switchProject = (next: string) => {
    const form = dock.get().entries.find((entry) => entry.id === note.id)?.form;
    setProjectId(next);
    if (form && isRewritten(form)) {
      dock.retarget(note.id, next);
      return;
    }
    dock.drop(note.id);
    const id = quickNote(next, 'sheet');
    setNote({ id, handle: dock.handle(id), resumed: writtenBefore(id) });
  };

  const close = () => {
    if (busy) return;
    const form = dock.get().entries.find((entry) => entry.id === note.id)?.form;
    if (form && !isRewritten(form)) dock.drop(note.id);
    setOpen(false);
  };
  const clear = () => {
    dock.drop(note.id);
    const id = freshNote(projectId);
    setNote({ id, handle: dock.handle(id), resumed: false });
  };
  const full = () => {
    setOpen(false);
    void navigate(v1.newIssue(projectId), { state: { quickNote: note.id } satisfies QuickNoteState });
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <SheetContent aria-describedby={undefined} className="pt-2.5">
        <div aria-hidden className="mx-auto mb-1 h-1 w-9 shrink-0 rounded-full bg-input" />
        {saved ? (
          <SavedNote issue={saved} project={project?.name} onClose={() => setOpen(false)} />
        ) : (
          <>
            <SheetHeader className="shrink-0 pr-3 pb-1.5">
              <SheetTitle>新建 Issue</SheetTitle>
              <ProjectPicker
                value={projectId}
                current={current}
                entryId={note.id}
                onChange={switchProject}
                disabled={busy}
              />
            </SheetHeader>
            {note.resumed && (
              <div className="mx-4 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-[3px] bg-secondary py-0.5 pr-0.5 pl-3 text-[0.8125rem]">
                <span className="text-muted-foreground">接着上次没存的</span>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={clear}>
                  清空
                </Button>
              </div>
            )}
            {note.handle && (
              <IssueForm
                key={note.id}
                projectId={projectId}
                handle={note.handle}
                place="sheet"
                focusTitle
                onSaved={(issue) => {
                  dock.drop(note.id);
                  setSaved(issue);
                }}
                onFull={full}
              />
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** The sheet once the draft is saved: its lamp, number, title and project, and the two ways on. */
function SavedNote({ issue, project, onClose }: { issue: Issue; project: string | undefined; onClose: () => void }) {
  const details = [project, issueStatusLabel(displayStatus(issue)), initialSessionLabel(issue.run)].filter(Boolean).join(' · ');
  return (
    <div className="px-4 pb-3">
      <SheetHeader className="px-0">
        <Lamp tone={indicationOf(issue).tone} />
        <SheetTitle>已存为草稿</SheetTitle>
      </SheetHeader>
      <div className="rounded-[3px] border border-panel-edge bg-secondary px-3 py-2.5">
        <p className="font-semibold wrap-anywhere">
          <IssueNumber number={issue.number} /> {issue.title}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{details}</p>
      </div>
      <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">之后在它的 Issue 页里启动。</p>
      <div className="mt-3 flex gap-2">
        <Button asChild variant="secondary" size="lg" className="flex-1">
          <Link to={v1.issue(issue.id)} onClick={onClose}>
            打开 #{issue.number}
          </Link>
        </Button>
        {/* The focus leaves the title field: the keyboard goes down and the result shows whole. */}
        <Button type="button" size="lg" className="flex-[1.4]" autoFocus onClick={onClose}>
          完成
        </Button>
      </div>
    </div>
  );
}
