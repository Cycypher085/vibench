import { draftSignature, isRewritten, seedDraft, type DockEntry, type DraftData } from './form-dock.ts';
import { initialSessionLabel, type InitialSetting } from './initial-session.ts';
import type { AgentSelection, IssueChoices, ProjectSummary, Workspace } from './api/types.ts';
import { providerLabel, providerOf } from './claude-provider.ts';
import type { IssueCheck } from './forms.ts';

// The ＋ on the right of every top bar: a new issue written without leaving the page. From 1024px it
// opens the pinned window, narrower a sheet with only the title, the description and the files.
// Both keep what is written as a pinned entry, and both choose its project in the same picker
// (kb/docs/web/workbench.md「从顶栏新建」).

/** Where the ＋ writes: the pinned window from 1024px, the quick sheet narrower. */
export type QuickPlace = 'window' | 'sheet';

/** A plain click opens in place; with a modifier or another button the browser follows the link to the form. */
export function opensInPlace(
  event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * The unsaved new issue of the project the ＋ goes on with: one not created yet, in its form, the
 * latest changed. The sheet goes on with it written or not; the window only with one nothing is
 * written in, the written ones stay on the strip and the ＋ opens another.
 */
export function quickEntry(entries: DockEntry[], projectId: string, place: QuickPlace): DockEntry | undefined {
  return entries
    .filter(
      (entry) =>
        entry.projectId === projectId &&
        entry.issueId === undefined &&
        entry.view === 'form' &&
        entry.form !== undefined &&
        (place === 'sheet' || !isRewritten(entry.form)),
    )
    .reduce<DockEntry | undefined>(
      (latest, entry) => (!latest || entry.updatedAt > latest.updatedAt ? entry : latest),
      undefined,
    );
}

/**
 * The sheet's line under the files: what the rest of the new issue is, the last new issue's choices
 * (or the defaults) and the workspace.
 */
export function quickSummary({
  setting,
  workspace,
  fromLast,
  selection,
}: {
  setting: InitialSetting;
  workspace: Workspace;
  fromLast: boolean;
  selection?: AgentSelection;
}): { lead: string; parts: string[] } {
  return {
    lead: fromLast ? '其余沿用上次' : '其余按默认',
    parts: [
      initialSessionLabel(setting),
      ...(selection?.agent === 'claude' ? [providerLabel(providerOf(selection))] : []),
      workspace === 'worktree' ? '独立工作区' : '主工作区',
    ],
  };
}

/**
 * A new issue opened from what was read of the last choices, once the latest are read: its settings
 * become theirs while none of them was changed, the title, the description and the files kept. It
 * still counts as unchanged when nothing was written. Changed settings are left as they are.
 */
export function withFreshChoices(current: DraftData, choices: IssueChoices | null): DraftData {
  const blank = { ...current, input: { ...current.input, title: '', description: '' }, attachments: [] };
  if (draftSignature(blank) !== current.opening) return current;
  const seed = seedDraft(undefined, choices);
  return {
    ...seed,
    input: { ...seed.input, title: current.input.title, description: current.input.description },
    attachments: current.attachments,
  };
}

/** What stops the sheet's 存为草稿, the form's check said for a sheet that cannot start: nothing once it can save. */
export function quickHint(check: IssueCheck): string | undefined {
  if (check.ok) return undefined;
  return check.invalid.length > 0 ? check.hint : '填了标题就能存为草稿。';
}

/** What the project picker orders by: a project as the project list gives it. */
export type OrderedProject = Pick<ProjectSummary, 'id' | 'name' | 'createdAt' | 'lastIssueCreatedAt'>;

/**
 * The picker's order: by the latest issue created in the project, the latest first, the same time
 * by name; then the projects without issues, the newest added first. A new array.
 */
export function projectOrder<T extends OrderedProject>(projects: T[]): T[] {
  return [...projects].sort((a, b) => {
    if (a.lastIssueCreatedAt !== null && b.lastIssueCreatedAt !== null)
      return a.lastIssueCreatedAt === b.lastIssueCreatedAt
        ? a.name.localeCompare(b.name)
        : b.lastIssueCreatedAt.localeCompare(a.lastIssueCreatedAt);
    if (a.lastIssueCreatedAt !== null) return -1;
    if (b.lastIssueCreatedAt !== null) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/** A new issue written in and not saved: not created yet, in its form, changed since it opened. */
const writtenNote = (entry: DockEntry) =>
  entry.issueId === undefined && entry.view === 'form' && entry.form !== undefined && isRewritten(entry.form);

/** The projects with a written, unsaved new issue (有没存的), the one being written (`exceptId`) left out. */
export function unsavedProjects(entries: DockEntry[], exceptId?: string): Set<string> {
  return new Set(
    entries.filter((entry) => entry.id !== exceptId && writtenNote(entry)).map((entry) => entry.projectId),
  );
}

/**
 * The project the ＋ writes in. The page's project when it has one. Otherwise the sheet goes on with
 * the latest changed written note while its project is still listed; the window does not, those
 * notes are on the strip. Then the first in the picker's order, none without projects.
 */
export function quickProject({
  trail,
  projects,
  entries,
  place,
}: {
  trail?: string;
  projects: OrderedProject[];
  entries: DockEntry[];
  place: QuickPlace;
}): string | undefined {
  if (trail) return trail;
  if (place === 'sheet') {
    const latest = entries
      .filter(writtenNote)
      .reduce<DockEntry | undefined>(
        (found, entry) => (!found || entry.updatedAt > found.updatedAt ? entry : found),
        undefined,
      );
    if (latest && projects.some((project) => project.id === latest.projectId)) return latest.projectId;
  }
  return projectOrder(projects)[0]?.id;
}
