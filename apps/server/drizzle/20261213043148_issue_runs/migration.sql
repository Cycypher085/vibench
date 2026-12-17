CREATE TABLE `issue_revisions` (
	`issueId` text PRIMARY KEY,
	`revision` text NOT NULL,
	CONSTRAINT `fk_issue_revisions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `issue_runs` (
	`issueId` text PRIMARY KEY,
	`taskBranch` text NOT NULL,
	`deviceId` text,
	`agent` text DEFAULT 'claude' NOT NULL,
	`provider` text,
	`model` text DEFAULT 'claude-opus-5-5' NOT NULL,
	`effort` text,
	`initial_kind` text DEFAULT 'default' NOT NULL,
	`design_skills` integer DEFAULT true NOT NULL,
	`execute_agent` text,
	`execute_provider` text,
	`execute_model` text,
	`execute_effort` text,
	`planMode` integer NOT NULL,
	`workspace` text NOT NULL,
	`extraRequirements` text,
	`status` text NOT NULL,
	`errorText` text,
	`attentionReason` text,
	`attentionSince` text,
	`attentionPushedSince` text,
	`attentionActivityId` text,
	`attentionReportId` text,
	`attentionNote` text,
	`shelvedReason` text,
	`shelvedAt` text,
	`endedAt` text,
	`verificationMode` text DEFAULT 'auto' NOT NULL,
	`verificationAgent` text,
	`verificationProvider` text,
	`verificationModel` text,
	`verificationEffort` text,
	`autoReview` integer DEFAULT false NOT NULL,
	`reviewAgent` text,
	`reviewProvider` text,
	`reviewModel` text,
	`reviewEffort` text,
	`toMergeAt` text,
	`mergeAgent` text,
	`mergeProvider` text,
	`mergeModel` text,
	`mergeEffort` text,
	`autoMerge` integer DEFAULT false NOT NULL,
	`mainReleasedAt` text,
	`mainReclaimedAt` text,
	`claudeRuntimeOverride` text,
	CONSTRAINT `fk_issue_runs_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_issue_runs_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `kanban_placements` (
	`issueId` text PRIMARY KEY,
	`categoryId` text NOT NULL,
	`previousCategoryId` text,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_kanban_placements_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_kanban_placements_categoryId_categories_id_fk` FOREIGN KEY (`categoryId`) REFERENCES `categories`(`id`),
	CONSTRAINT `fk_kanban_placements_previousCategoryId_categories_id_fk` FOREIGN KEY (`previousCategoryId`) REFERENCES `categories`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `__new_issues` (
	`id` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`planned` integer DEFAULT false NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`endedAt` text,
	CONSTRAINT `fk_issues_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`)
);
--> statement-breakpoint
-- vibench:logs issue_runs
INSERT INTO issue_runs (
  issueId, taskBranch, deviceId, agent, provider,
  model, effort, initial_kind, design_skills,
  execute_agent, execute_provider, execute_model, execute_effort,
  planMode, workspace, extraRequirements, status,
  errorText, attentionReason, attentionSince, attentionPushedSince,
  attentionActivityId, attentionReportId, attentionNote, shelvedReason,
  shelvedAt, endedAt, verificationMode, verificationAgent,
  verificationProvider, verificationModel, verificationEffort, autoReview,
  reviewAgent, reviewProvider, reviewModel, reviewEffort,
  toMergeAt, mergeAgent, mergeProvider, mergeModel,
  mergeEffort, autoMerge, mainReleasedAt, mainReclaimedAt,
  claudeRuntimeOverride
)
SELECT
  id, taskBranch, deviceId, agent, provider,
  model, effort, initial_kind, design_skills,
  execute_agent, execute_provider, execute_model, execute_effort,
  planMode, workspace, extraRequirements, status,
  errorText, attentionReason, attentionSince, attentionPushedSince,
  attentionActivityId, attentionReportId, attentionNote, shelvedReason,
  shelvedAt, endedAt, verificationMode, verificationAgent,
  verificationProvider, verificationModel, verificationEffort, autoReview,
  reviewAgent, reviewProvider, reviewModel, reviewEffort,
  toMergeAt, mergeAgent, mergeProvider, mergeModel,
  mergeEffort, autoMerge, mainReleasedAt, mainReclaimedAt,
  claudeRuntimeOverride
FROM issues ORDER BY rowid;
--> statement-breakpoint
-- vibench:logs issue_revisions
INSERT INTO issue_revisions (issueId, revision) SELECT id, updatedAt FROM issues ORDER BY rowid;
--> statement-breakpoint
-- vibench:logs kanban_placements
INSERT INTO kanban_placements (issueId, categoryId, previousCategoryId, updatedAt)
SELECT i.id, i.categoryId, json_extract(q.payload, '$.restoreCategoryId'), i.updatedAt
FROM issues i LEFT JOIN issue_queue q ON q.issueId = i.id AND q.kind = 'start' AND q.failedAt IS NULL
ORDER BY i.rowid;
--> statement-breakpoint
INSERT INTO __new_issues (id, projectId, number, title, description, state, planned, createdAt, updatedAt, endedAt)
SELECT id, projectId, number, title, description,
  CASE status WHEN 'done' THEN 'done' WHEN 'cancelled' THEN 'dropped' ELSE 'open' END,
  0, createdAt, updatedAt, endedAt
FROM issues ORDER BY rowid;
--> statement-breakpoint
-- Compare while the old table is still present, including NULLs in optional settings.
CREATE TABLE __check_issue_runs (ok integer NOT NULL CHECK (ok = 1));
--> statement-breakpoint
INSERT INTO __check_issue_runs
SELECT n = (SELECT count(*) FROM issue_runs)
   AND n = (SELECT count(*) FROM kanban_placements)
   AND n = (SELECT count(*) FROM issue_revisions)
   AND n = (SELECT count(*) FROM __new_issues)
   AND n = (
     SELECT count(*) FROM issues i
     JOIN __new_issues c ON c.id = i.id
     JOIN issue_runs r ON r.issueId = i.id
     JOIN issue_revisions v ON v.issueId = i.id
     JOIN kanban_placements p ON p.issueId = i.id
     LEFT JOIN issue_queue q ON q.issueId = i.id AND q.kind = 'start' AND q.failedAt IS NULL
     WHERE c.projectId IS i.projectId AND c.number IS i.number
       AND c.title IS i.title AND c.description IS i.description
       AND c.createdAt IS i.createdAt AND c.updatedAt IS i.updatedAt AND c.endedAt IS i.endedAt
       AND c.planned = 0 AND (
         (c.state = 'done' AND r.status = 'done') OR
         (c.state = 'dropped' AND r.status = 'cancelled') OR
         (c.state = 'open' AND r.status IN ('draft', 'waiting', 'running', 'needs_attention',
           'error', 'usage_limited', 'pending_acceptance', 'pending_merge'))
       )
       AND v.revision IS i.updatedAt AND p.updatedAt IS i.updatedAt
       AND p.categoryId IS i.categoryId AND p.previousCategoryId IS json_extract(q.payload, '$.restoreCategoryId')
       AND r.taskBranch IS i.taskBranch
       AND r.deviceId IS i.deviceId
       AND r.agent IS i.agent
       AND r.provider IS i.provider
       AND r.model IS i.model
       AND r.effort IS i.effort
       AND r.initial_kind IS i.initial_kind
       AND r.design_skills IS i.design_skills
       AND r.execute_agent IS i.execute_agent
       AND r.execute_provider IS i.execute_provider
       AND r.execute_model IS i.execute_model
       AND r.execute_effort IS i.execute_effort
       AND r.planMode IS i.planMode
       AND r.workspace IS i.workspace
       AND r.extraRequirements IS i.extraRequirements
       AND r.status IS i.status
       AND r.errorText IS i.errorText
       AND r.attentionReason IS i.attentionReason
       AND r.attentionSince IS i.attentionSince
       AND r.attentionPushedSince IS i.attentionPushedSince
       AND r.attentionActivityId IS i.attentionActivityId
       AND r.attentionReportId IS i.attentionReportId
       AND r.attentionNote IS i.attentionNote
       AND r.shelvedReason IS i.shelvedReason
       AND r.shelvedAt IS i.shelvedAt
       AND r.endedAt IS i.endedAt
       AND r.verificationMode IS i.verificationMode
       AND r.verificationAgent IS i.verificationAgent
       AND r.verificationProvider IS i.verificationProvider
       AND r.verificationModel IS i.verificationModel
       AND r.verificationEffort IS i.verificationEffort
       AND r.autoReview IS i.autoReview
       AND r.reviewAgent IS i.reviewAgent
       AND r.reviewProvider IS i.reviewProvider
       AND r.reviewModel IS i.reviewModel
       AND r.reviewEffort IS i.reviewEffort
       AND r.toMergeAt IS i.toMergeAt
       AND r.mergeAgent IS i.mergeAgent
       AND r.mergeProvider IS i.mergeProvider
       AND r.mergeModel IS i.mergeModel
       AND r.mergeEffort IS i.mergeEffort
       AND r.autoMerge IS i.autoMerge
       AND r.mainReleasedAt IS i.mainReleasedAt
       AND r.mainReclaimedAt IS i.mainReclaimedAt
       AND r.claudeRuntimeOverride IS i.claudeRuntimeOverride
   )
FROM (SELECT count(*) AS n FROM issues);
--> statement-breakpoint
DROP TABLE __check_issue_runs;
--> statement-breakpoint
DROP TABLE `issues`;--> statement-breakpoint
ALTER TABLE `__new_issues` RENAME TO `issues`;--> statement-breakpoint
CREATE INDEX `issues_project` ON `issues` (`projectId`,`createdAt`);--> statement-breakpoint
CREATE UNIQUE INDEX `issues_project_number` ON `issues` (`projectId`,`number`);--> statement-breakpoint
CREATE INDEX `kanban_placements_category` ON `kanban_placements` (`categoryId`);