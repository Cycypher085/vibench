CREATE TABLE `__new_issues` (
 `number` integer NOT NULL,
 `taskBranch` text NOT NULL,
  id text PRIMARY KEY,
  projectId text NOT NULL REFERENCES projects(id),
  categoryId text NOT NULL REFERENCES categories(id),
  agent text DEFAULT 'claude' NOT NULL,
  model text DEFAULT 'claude-opus-5-5' NOT NULL,
  effort text,
  title text NOT NULL,
  description text NOT NULL,
  planMode integer NOT NULL,
  workspace text NOT NULL,
  extraRequirements text,
  status text NOT NULL,
  errorText text,
  createdAt text NOT NULL,
  updatedAt text NOT NULL
, `attentionReason` text, `attentionSince` text, `attentionActivityId` text, `attentionNote` text, `shelvedReason` text, `shelvedAt` text, `endedAt` text, `deviceId` text REFERENCES devices(id), `autoAcceptance` integer DEFAULT false NOT NULL, `acceptanceAgent` text, `acceptanceModel` text, `acceptanceEffort` text, "followUpRequest" text, `autoReview` integer DEFAULT 0 NOT NULL, `reviewAgent` text, `reviewModel` text, `reviewEffort` text, `attentionPushedSince` text, `claudeRuntimeOverride` text);
--> statement-breakpoint
INSERT INTO __new_issues (rowid, number, taskBranch, `id`, `projectId`, `categoryId`, `agent`, `model`, `effort`, `title`, `description`, `planMode`, `workspace`, `extraRequirements`, `status`, `errorText`, `createdAt`, `updatedAt`, `attentionReason`, `attentionSince`, `attentionActivityId`, `attentionNote`, `shelvedReason`, `shelvedAt`, `endedAt`, `deviceId`, `autoAcceptance`, `acceptanceAgent`, `acceptanceModel`, `acceptanceEffort`, `followUpRequest`, `autoReview`, `reviewAgent`, `reviewModel`, `reviewEffort`, `attentionPushedSince`, `claudeRuntimeOverride`)
SELECT original_rowid, n, COALESCE((SELECT branch FROM issue_worktrees w WHERE w.issueId = numbered.id), CASE WHEN EXISTS (SELECT 1 FROM sessions s WHERE s.issueId = numbered.id) THEN 'vibench/' || id ELSE 'vibench/' || n END), `id`, `projectId`, `categoryId`, `agent`, `model`, `effort`, `title`, `description`, `planMode`, `workspace`, `extraRequirements`, `status`, `errorText`, `createdAt`, `updatedAt`, `attentionReason`, `attentionSince`, `attentionActivityId`, `attentionNote`, `shelvedReason`, `shelvedAt`, `endedAt`, `deviceId`, `autoAcceptance`, `acceptanceAgent`, `acceptanceModel`, `acceptanceEffort`, `followUpRequest`, `autoReview`, `reviewAgent`, `reviewModel`, `reviewEffort`, `attentionPushedSince`, `claudeRuntimeOverride`
FROM (SELECT *, rowid AS original_rowid, ROW_NUMBER() OVER (PARTITION BY projectId ORDER BY createdAt, id) AS n FROM issues) numbered;
--> statement-breakpoint
DROP TABLE issues;
--> statement-breakpoint
ALTER TABLE __new_issues RENAME TO issues;
--> statement-breakpoint
CREATE INDEX issues_project ON issues (projectId, createdAt);
--> statement-breakpoint
CREATE UNIQUE INDEX issues_project_number ON issues (projectId, number);
--> statement-breakpoint
ALTER TABLE projects ADD lastIssueNumber integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE projects SET lastIssueNumber = COALESCE((SELECT MAX(number) FROM issues WHERE projectId = projects.id), 0);
