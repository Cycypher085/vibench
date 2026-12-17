CREATE TABLE `issue_attention_spans` (
	`activityId` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`since` text NOT NULL,
	`until` text,
	`outcome` text,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_attention_spans_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
CREATE TABLE `issue_run_activities` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`position` integer NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`sessionId` text,
	`sessionItemId` integer,
	CONSTRAINT `fk_issue_run_activities_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_run_activities_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
CREATE TABLE `issue_timeline_counter` (
	`last` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `__new_issue_activities` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`position` integer NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_activities_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
INSERT INTO issue_timeline_counter (last) SELECT coalesce(max(rowid), 0) FROM issue_activities;
--> statement-breakpoint
-- vibench:logs issue_attention_spans
INSERT INTO issue_attention_spans (activityId, issueId, since, until, outcome, updatedAt)
SELECT id, issueId, attentionSince, attentionUntil, attentionOutcome, updatedAt
FROM issue_activities WHERE attentionSince IS NOT NULL;
--> statement-breakpoint
-- Keep mixed edits together, as in activityOwner.
INSERT INTO __new_issue_activities (id, issueId, kind, data, position, createdAt, updatedAt)
SELECT id, issueId, kind, data, rowid, createdAt, updatedAt FROM issue_activities a
WHERE kind IN ('created', 'comment', 'issue_created', 'cancelled', 'reopened')
   OR (kind = 'accepted' AND json_extract(data, '$.stage') IS NOT 'to_merge')
   OR (kind = 'edited' AND EXISTS (
     SELECT 1 FROM json_each(a.data, '$.changes')
     WHERE json_extract(value, '$.field') IN ('title', 'description', 'dependsOn', 'attachments')
   ));
--> statement-breakpoint
-- vibench:logs issue_run_activities
INSERT INTO issue_run_activities (id, issueId, kind, data, position, createdAt, updatedAt, sessionId, sessionItemId)
SELECT id, issueId, kind, data, rowid, createdAt, updatedAt, sessionId, sessionItemId
FROM issue_activities a WHERE NOT EXISTS (SELECT 1 FROM __new_issue_activities WHERE id = a.id);
--> statement-breakpoint
CREATE TABLE __check_activities (ok integer NOT NULL CHECK (ok = 1));
--> statement-breakpoint
WITH combined AS (
  SELECT id, issueId, kind, data, position, createdAt, updatedAt, NULL AS sessionId, NULL AS sessionItemId
  FROM __new_issue_activities
  UNION ALL
  SELECT id, issueId, kind, data, position, createdAt, updatedAt, sessionId, sessionItemId FROM issue_run_activities
)
INSERT INTO __check_activities
SELECT (SELECT count(*) FROM issue_activities) = (SELECT count(*) FROM combined)
   AND (SELECT count(DISTINCT id) FROM combined) = (SELECT count(*) FROM combined)
   AND (SELECT count(*) FROM issue_activities) = (
     SELECT count(*) FROM issue_activities a JOIN combined c ON c.id = a.id
     WHERE c.position = a.rowid AND c.issueId = a.issueId AND c.kind = a.kind AND c.data = a.data
       AND c.createdAt = a.createdAt AND c.updatedAt = a.updatedAt
       AND c.sessionId IS a.sessionId AND c.sessionItemId IS a.sessionItemId
   )
   AND (SELECT count(*) FROM issue_attention_spans) = (SELECT count(attentionSince) FROM issue_activities)
   AND (SELECT count(*) FROM issue_attention_spans) = (
     SELECT count(*) FROM issue_attention_spans s JOIN issue_activities a ON a.id = s.activityId
     JOIN combined c ON c.id = s.activityId
     WHERE c.issueId = s.issueId AND s.since = a.attentionSince AND s.until IS a.attentionUntil
       AND s.outcome IS a.attentionOutcome AND s.updatedAt = a.updatedAt
   );
--> statement-breakpoint
DROP TABLE __check_activities;
--> statement-breakpoint
-- vibench:removes-rows issue_activities
DROP TABLE issue_activities;
--> statement-breakpoint
ALTER TABLE `__new_issue_activities` RENAME TO `issue_activities`;--> statement-breakpoint
CREATE INDEX `issue_activities_issue` ON `issue_activities` (`issueId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `issue_attention_spans_issue` ON `issue_attention_spans` (`issueId`);--> statement-breakpoint
CREATE INDEX `issue_run_activities_issue` ON `issue_run_activities` (`issueId`,`createdAt`);