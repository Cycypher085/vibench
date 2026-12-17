import { activityUpdated } from './issue-views/activities.ts';
import { onRunStatusChanged } from './issue-sessions/runs.ts';
import { dropQueueOnClose } from './issue-sessions/guards.ts';
import { followIssue, followRunStatus } from './kanban/follow.ts';
import { onActivityChanged, onIssueChanged } from './issues/changes.ts';
import { issueUpdated } from './issue-views/issue.ts';

// Loaded once by each entry point that writes Issues. Always build the view last.
onRunStatusChanged(followRunStatus);
onIssueChanged(dropQueueOnClose);
onIssueChanged(followIssue);
onIssueChanged(issueUpdated);
onActivityChanged(activityUpdated);
