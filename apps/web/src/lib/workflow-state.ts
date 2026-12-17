import type { Category, Issue, IssueCore, IssueRun } from './api/types.ts';
import { checkIssueComment, isBlank } from './forms.ts';
import { FAULT_TEXT, worktreeFault } from './worktree.ts';

export type WorkflowType = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'to_merge' | 'done' | 'cancelled';
export type WorkflowAction = 'move_backlog' | 'move_todo' | 'start' | 'accept' | 'cancel' | 'reopen';
export type ConfirmAction = Exclude<WorkflowAction, 'move_backlog' | 'move_todo'> | 'shelve';
const NAMES: Record<WorkflowType, string> = {
  backlog: 'Backlog',
  todo: 'To Do',
  in_progress: 'In Progress',
  in_review: 'In Review',
  to_merge: 'To Merge',
  done: 'Done',
  cancelled: 'Cancelled',
};
export interface WorkflowState {
  type: WorkflowType;
  name: string;
  tone: 'ink' | 'faint';
}
export interface WorkflowOption extends WorkflowState {
  current: boolean;
  description: string;
  action?: WorkflowAction;
  categoryId?: string;
}
/** What a workflow state is named by: a project's category, or as much of it as a Workbench card's glance holds. */
type NamingCategory = Pick<Category, 'id' | 'name' | 'type'>;
/** The execution goes on: started and not over. A status the web does not know counts as going on. */
export function runGoingOn(status: string): boolean {
  return status !== 'draft' && status !== 'done' && status !== 'cancelled';
}
/**
 * The status the old pages show (plates, lamps, the board, the Workbench's tabs): the execution's
 * while it goes on, else the issue's own state's, 草稿 for an open one (kb/plans/2026-12-09-deck/
 * issue-decoupling.md 第 8 节「显示用的状态」). The server shows it by the same table. A state the
 * web does not know follows the execution.
 */
export function displayStatus(issue: Pick<IssueCore, 'state'> & { run: Pick<IssueRun, 'status'> }): IssueRun['status'] {
  const { status } = issue.run;
  if (runGoingOn(status)) return status;
  if (issue.state === 'open') return 'draft';
  if (issue.state === 'done') return 'done';
  if (issue.state === 'dropped') return 'cancelled';
  return status;
}
/**
 * Ended, to be reopened before anything else: the execution not going on, other than an open draft.
 * An open issue whose execution ended (reopened apart from it) is reopened all the same; a closed
 * draft too, before it is edited or started.
 */
export const needsReopen = (issue: Issue) =>
  !runGoingOn(issue.run.status) && !(issue.run.status === 'draft' && issue.state === 'open');
/**
 * Ended as done by the user and waiting to be merged, as the server puts an issue in To Merge
 * (kb/docs/server-api.md): pending_merge, or the To Merge mark on a started issue not ended, which
 * stays while a merge session runs, fails or waits for usage.
 */
export function inToMerge(issue: { run: Pick<IssueRun, 'status' | 'toMergeAt'> }): boolean {
  if (issue.run.status === 'pending_merge') return true;
  return Boolean(issue.run.toMergeAt) && !['draft', 'done', 'cancelled'].includes(issue.run.status);
}
export function editableDraft(issue: Issue): boolean {
  return issue.run.status === 'draft' && !needsReopen(issue);
}

export function reopenLabel(issue: Issue): string {
  return issue.state === 'open' ? '重开执行' : '重新打开';
}

function closedDuringRun(issue: Issue) {
  return issue.state !== 'open' && runGoingOn(issue.run.status);
}

export function mergeOutcome(issue: Issue): string {
  if (closedDuringRun(issue))
    return inToMerge(issue) ? '合并成功后只结束执行，保留 Issue 的状态。' : '合并后保留 Issue 的状态，执行继续。';
  return inToMerge(issue) ? '合并成功后 Issue 自动完成。' : '合并由 Agent 完成，Issue 不会因此自动完成。';
}

export function cancelLabel(issue: Issue): string {
  return closedDuringRun(issue) ? '取消执行' : '取消 Issue';
}

function state(type: WorkflowType, categories: readonly NamingCategory[]): WorkflowState {
  return {
    type,
    name: type === 'cancelled' ? NAMES.cancelled : (categories.find((c) => c.type === type)?.name ?? NAMES[type]),
    tone: ['backlog', 'todo', 'cancelled'].includes(type) ? 'faint' : 'ink',
  };
}
/** A workflow state by its type alone: its default name and its plate (the appearance page's samples). */
export function workflowStateByType(type: WorkflowType): WorkflowState {
  return state(type, []);
}
/** A workflow state by its type, named as the project's categories name it (a plate's name). */
export function workflowStateNamed(type: WorkflowType, categories: readonly NamingCategory[]): WorkflowState {
  return state(type, categories);
}
export function workflowStateOf(issue: Issue, categories: readonly NamingCategory[]): WorkflowState {
  let type: WorkflowType = 'in_progress';
  const status = displayStatus(issue);
  if (status === 'draft')
    type = categories.find((c) => c.id === issue.board.categoryId)?.type === 'todo' ? 'todo' : 'backlog';
  else if (status === 'done' || status === 'cancelled') type = status === 'done' ? 'done' : 'cancelled';
  else if (inToMerge(issue)) type = 'to_merge';
  else if (issue.run.status === 'pending_acceptance') type = 'in_review';
  return state(type, categories);
}
/**
 * A Workbench card's workflow state, from the category its glance names, so the home page reads no
 * categories: the name is that category's when it is of the state's type (the server moves the
 * issue's category with its status), the default name otherwise.
 */
export function cardWorkflowState(issue: Issue, category: Pick<Category, 'name' | 'type'>): WorkflowState {
  return workflowStateOf(issue, [{ id: issue.board.categoryId, ...category }]);
}
export function workflowOptions(issue: Issue, categories: Category[]): WorkflowOption[] {
  const current = workflowStateOf(issue, categories).type;
  const fault = worktreeFault(issue);
  const types: WorkflowType[] = ['backlog', 'todo', 'in_progress', 'in_review', 'to_merge', 'done'];
  const defaultPosition = [...types];
  types.sort(
    (a, b) =>
      (categories.find((c) => c.type === a)?.position ?? defaultPosition.indexOf(a)) -
      (categories.find((c) => c.type === b)?.position ?? defaultPosition.indexOf(b)),
  );
  return [...types, 'cancelled' as const].map((type) => {
    const option: WorkflowOption = { ...state(type, categories), current: type === current, description: '' };
    if (needsReopen(issue)) {
      if ((issue.run.session === null && type === 'backlog') || (issue.run.session !== null && type === 'in_progress'))
        return {
          ...option,
          action: 'reopen',
          description: option.current
            ? 'Issue 已打开，重开执行后可以编辑草稿'
            : issue.run.session === null
              ? '重新打开，回到草稿，可以编辑'
              : '重新打开，不启动 Agent',
        };
      return {
        ...option,
        description: option.current
          ? '当前工作流状态'
          : '先' + (issue.state === 'open' ? '重开执行' : '重新打开 Issue'),
      };
    }
    if (option.current) return { ...option, description: '当前工作流状态' };
    if (type === 'backlog' || type === 'todo') {
      const category = categories.find((c) => c.type === type);
      return {
        ...option,
        action: issue.run.status === 'draft' && category ? `move_${type}` : undefined,
        categoryId: category?.id,
        description: issue.run.status === 'draft' ? `移到 ${option.name}，保持草稿` : '已启动的 Issue 不能回到未开始',
      };
    }
    if (type === 'in_progress')
      return {
        ...option,
        action: issue.run.status === 'draft' && !isBlank(issue.description) ? 'start' : undefined,
        description:
          issue.run.status === 'draft'
            ? isBlank(issue.description)
              ? '先填写描述才能启动'
              : '启动 Issue，Agent 开始工作'
            : '发消息让 Agent 接着做就回到 In Progress',
      };
    if (type === 'in_review') return { ...option, description: '验证结论等你确认时进入' };
    if (type === 'to_merge') return { ...option, description: 'worktree Issue 确认通过或完成后进入' };
    // Its worktree directory missing holds the issue up (KI-118): not pushed on to merging or done meanwhile.
    if (type === 'done' && fault) return { ...option, description: FAULT_TEXT[fault] };
    return {
      ...option,
      action: type === 'done' ? 'accept' : 'cancel',
      description:
        type === 'done'
          ? doneDescription(issue)
          : closedDuringRun(issue)
            ? '只取消执行，保留 Issue 的状态'
            : '结束 Issue，记为取消',
    };
  });
}

/**
 * What choosing Done does: In Review it confirms the verdict, otherwise it ends with none (不经验证);
 * a worktree issue goes to To Merge first while there is work to merge (the server looks at git when it
 * is chosen, so it is said as a condition), one in To Merge ends unmerged.
 */
function doneDescription(issue: Issue): string {
  if (closedDuringRun(issue)) {
    if (inToMerge(issue)) return '不经合并，直接结束执行，保留 Issue 的状态';
    const next = issue.run.workspace === 'worktree' ? '有改动时进入 To Merge，否则结束执行' : '只结束执行';
    return (inReview(issue) ? '确认通过后，' : '') + next + '，保留 Issue 的状态';
  }
  if (issue.run.status === 'draft') return '结束草稿，记为完成';
  if (inToMerge(issue)) return '不经合并，直接结束 Issue';
  const worktree = issue.run.workspace === 'worktree';
  if (inReview(issue)) return worktree ? '确认通过，有待合并的工作就进入 To Merge 等待合并，没有就直接完成' : '确认通过，结束 Issue';
  return worktree ? '有待合并的工作就进入 To Merge 等待合并，没有就直接完成' : '直接结束 Issue';
}

/**
 * What the verdict card's 确认通过 (or 完成) does, said after it (KI-137): a worktree issue not yet in
 * To Merge goes there to wait for the merge if there is work to merge and ends otherwise, as the Done
 * option says it (the server looks at git when it is clicked; the web does not guess); one in To Merge
 * (a merge session's verification, merged already) and a main-branch one end. On an issue already ended
 * only the execution ends.
 */
export function verdictOutcome(issue: Issue): string {
  const worktree = issue.run.workspace === 'worktree';
  if (issue.state === 'open') return worktree && !inToMerge(issue) ? '有待合并的工作就进入 To Merge 等待合并，没有就直接完成' : '结束这个 Issue';
  return worktree && issue.run.attention?.reason !== 'merge_needs_user'
    ? '有待合并的改动就进 To Merge，否则结束执行。Issue 状态不变'
    : '只结束执行，Issue 状态不变';
}

/**
 * In Review: a verification verdict waits for the user to confirm it (pass or 待你确认), as
 * `workflowStateOf` has it. The server records ending it then as 确认通过, any other as 完成.
 */
function inReview(issue: { run: Pick<IssueRun, 'status' | 'toMergeAt'> }): boolean {
  return issue.run.status === 'pending_acceptance' && !inToMerge(issue);
}

/**
 * Ending an issue as done, by its name: 确认通过 confirms the verdict of one In Review, 标记为完成 a
 * draft, 完成 any other (To Merge too). By the state, not by what waits: the name does not jump when
 * the attention is cleared.
 */
export function acceptLabel(issue: Issue): string {
  if (closedDuringRun(issue)) return inReview(issue) ? '确认执行通过' : '完成执行';
  if (issue.run.status === 'draft') return '标记为完成';
  return inReview(issue) ? '确认通过' : '完成';
}

/** While ending as done is on its way: 确认中… In Review, 完成中… otherwise. */
export function acceptPending(issue: { run: Pick<IssueRun, 'status' | 'toMergeAt'> }): string {
  return inReview(issue) ? '确认中…' : '完成中…';
}

/**
 * Whether a workflow change asks in the sheet before it is sent: starting, cancelling and shelving always;
 * ending as done (确认通过, 完成, 标记为完成) and reopening can be taken back, so only when the agent
 * at work would be interrupted.
 */
export function asksFirst(action: ConfirmAction, interrupt: boolean): boolean {
  return action === 'start' || action === 'cancel' || action === 'shelve' || interrupt;
}

/** One step of a change in the sheet: what is asked, what the user chose, the comment as typed. */
export interface ChangeStep {
  action: ConfirmAction;
  interrupt: boolean;
  acknowledgeUnmerged: boolean;
  comment: string;
  unmerged?: string;
}

/**
 * The body of the request for a change. A comment goes with cancelling and shelving only, exactly as
 * typed; left empty (or, which the sheet does not allow, blank or too long) it is not sent.
 */
export function changeInput(change: Omit<ChangeStep, 'unmerged'>): {
  interrupt?: true;
  acknowledgeUnmerged?: true;
  comment?: string;
} {
  const comments = change.action === 'cancel' || change.action === 'shelve';
  return {
    ...(change.action !== 'shelve' && change.interrupt && { interrupt: true as const }),
    ...(change.action !== 'shelve' && change.acknowledgeUnmerged && { acknowledgeUnmerged: true as const }),
    ...(comments && change.comment !== '' && checkIssueComment(change.comment).ok && { comment: change.comment }),
  };
}

/**
 * Where the sheet goes after the server refused: issue_busy asks to interrupt, worktree_unmerged to
 * go on with work left to merge; the comment stays as it was. Anything else, or a step already
 * taken, is an error to say.
 */
export function refusedStep<T extends ChangeStep>(change: T, code: string, message: string): T | undefined {
  if (code === 'issue_busy' && !change.interrupt) return { ...change, interrupt: true, unmerged: undefined };
  if (code === 'worktree_unmerged' && !change.acknowledgeUnmerged) return { ...change, unmerged: message };
  return undefined;
}

const TO_MERGE_NOTE = '进入 To Merge，点 Merge 合并，合并成功后自动完成；已经没有要合并的就直接完成。';

export function confirmWords(
  action: ConfirmAction,
  issue: Issue,
  step: { interrupt?: boolean; unmerged?: string } = {},
) {
  const draft = issue.run.status === 'draft';
  // A worktree issue ended as done goes to To Merge while work is left to merge (the server looks at git).
  const toMerge = action === 'accept' && !draft && issue.run.workspace === 'worktree' && !inToMerge(issue);
  const button =
    action === 'start'
      ? '启动'
      : action === 'reopen'
        ? reopenLabel(issue)
        : action === 'cancel'
          ? cancelLabel(issue)
          : action === 'shelve'
            ? '搁置'
            : acceptLabel(issue);
  const executionOnly = closedDuringRun(issue) && (action === 'accept' || action === 'cancel');
  const title = executionOnly
    ? action === 'cancel'
      ? '取消这次执行？'
      : inReview(issue)
        ? '确认这次执行通过？'
        : '结束这次执行？'
    : action === 'start'
      ? '启动这个 Issue？'
      : action === 'reopen'
        ? issue.state === 'open'
          ? '重新打开执行？'
          : '重新打开这个 Issue？'
        : action === 'cancel'
          ? '取消这个 Issue？'
          : action === 'shelve'
            ? '搁置这个 Issue？'
            : draft
              ? '把这个草稿标记为完成？'
              : inToMerge(issue)
                ? '结束这个 Issue？'
                : inReview(issue)
                  ? '确认这个 Issue 通过？'
                  : '完成这个 Issue？';
  const description = step.unmerged
    ? `${step.unmerged}。继续后回收 worktree，没合并的任务分支会保留；有未提交改动时保留目录。`
    : action === 'shelve'
      ? '先不处理，移出「待你处理」，Issue 的状态不变。'
      : action === 'start'
        ? 'Agent 将按当前配置开始工作。'
        : action === 'reopen'
          ? issue.run.session === null
            ? '回到 Backlog 草稿，可以继续编辑。'
            : '回到 In Progress，不启动 Agent。'
          : toMerge
            ? `${step.interrupt ? `Agent 正在工作，会先打断再${acceptLabel(issue)}。` : ''}${TO_MERGE_NOTE}`
            : step.interrupt
              ? 'Agent 正在工作，会先打断并结束会话，记录照常可以读。'
              : draft
                ? `结束草稿，记为${action === 'cancel' ? '取消' : '完成'}，不会启动 Agent。`
                : '结束 Issue 和仍在的会话，记录照常可以读。';
  const comment =
    action === 'cancel' || action === 'shelve'
      ? {
          label: '评论 · 可不填',
          hint: '记在这个 Issue 的动态里，Agent 用命令行也能读到',
          placeholder: action === 'cancel' ? '为什么取消？' : '为什么搁置？',
        }
      : undefined;
  return {
    title,
    description: executionOnly
      ? (step.unmerged
          ? description.replace(/。$/, '')
          : (step.interrupt ? '会先打断 Agent。' : '') +
            (action === 'cancel' ? '只取消执行，记录仍可查看' : doneDescription(issue))) +
        (issue.state === 'done' ? '。Issue 仍为完成。' : '。Issue 仍为放弃。')
      : action === 'reopen' && issue.state === 'open'
        ? 'Issue 已打开，这次只重新打开执行。' + description
        : description,
    button: step.unmerged ? `继续${button}` : step.interrupt ? `打断并${button}` : button,
    ...(comment && { comment }),
  };
}
