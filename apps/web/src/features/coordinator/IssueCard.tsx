import { useContext } from 'react';
import { IssueProject, OpenIssueDialog } from './open-issue.ts';
import { useIssues } from '../../app/queries.ts';
import { type IssueCall, issueCallWords, type IssueTarget, issueTarget } from '../../lib/coordinator-issue-card.ts';
import type { ThreadEntry } from '../../lib/coordinator-thread.ts';
import { formatClock } from '../../lib/format.ts';
import { Ic, WorkerLabel } from './parts.tsx';

/**
 * Each card reads the project's list itself: one request for them all, and only the cards are drawn
 * again when it comes, not the Thread (whose reader's place an extra pass of the page would move).
 * The title shares the action's line so a late list never pushes the reader down.
 */
interface CardProps {
  entry: ThreadEntry;
  call: IssueCall;
  inProgress?: boolean;
}

/**
 * A deleted Issue still has its place in the Thread, without an action.
 */
export function IssueCallCard(props: CardProps) {
  const project = useContext(IssueProject);
  return project ? <Linked project={project} {...props} /> : <Card {...props} target={{ kind: 'unknown' }} />;
}

function Linked({ project, ...props }: CardProps & { project: string }) {
  const issues = useIssues(project);
  return <Card {...props} target={issueTarget(props.call.n, issues.data)} />;
}

const ICONS: Record<IssueCall['kind'], string> = {
  read: 'doc',
  file: 'file',
  comment: 'send',
  create: 'plus',
  state: 'flag',
};

function Card({ entry, call, target, inProgress }: CardProps & { target: IssueTarget }) {
  const open = useContext(OpenIssueDialog);
  const body = (
    <>
      <Ic name={ICONS[call.kind]} />
      <span className="bd">
        <span className="ln">
          {call.worker ? <WorkerLabel name={call.worker} /> : null}
          <span className="t">
            {issueCallWords(call)}
            {target.kind === 'found' && <span className="issue-title">{target.title}</span>}
            {target.kind === 'gone' && <span className="issue-title">这个 Issue 已删除</span>}
          </span>
        </span>
      </span>
      <span className="end">
        {inProgress && <span>回合中</span>}
        <span className="tm">{formatClock(entry.at)}</span>
      </span>
    </>
  );
  return target.kind === 'found' && open ? (
    <button
      type="button"
      className="th-row th-issue"
      aria-haspopup="dialog"
      onClick={(event) =>
        open(
          call.n,
          event.currentTarget,
          call.text === undefined ? undefined : { worker: call.worker, text: call.text },
        )
      }
    >
      {body}
    </button>
  ) : (
    <div className="th-row th-issue">{body}</div>
  );
}
