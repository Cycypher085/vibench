-- Submissions (kb/plans/2026-11-10-unified-submissions-spec.md): the acceptances and Code Reviews of
-- acceptance_submissions and the batches of artifact_uploads become rows of submissions, told apart
-- by kind and numbered within the issue and the kind; ids, numbers, conclusions and files are kept.
-- What linked them to item versions becomes submission_files, which points at the file and says its
-- role. Evidence is no item any more: its items and versions go, its files stay. session_reports
-- lose their three links, submissions.reportId points back instead.
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`kind` text NOT NULL,
	`number` integer NOT NULL,
	`reportId` text,
	`conclusion` text,
	`verdict` text,
	`confirmItems` text,
	`title` text,
	`turnKey` integer DEFAULT 0 NOT NULL,
	`invalidatedAt` text,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_submissions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_submissions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_submissions_reportId_session_reports_id_fk` FOREIGN KEY (`reportId`) REFERENCES `session_reports`(`id`)
);
--> statement-breakpoint
CREATE TABLE `submission_files` (
	`submissionId` text NOT NULL,
	`fileId` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `submission_files_pk` PRIMARY KEY(`submissionId`, `fileId`),
	CONSTRAINT `fk_submission_files_submissionId_submissions_id_fk` FOREIGN KEY (`submissionId`) REFERENCES `submissions`(`id`),
	CONSTRAINT `fk_submission_files_fileId_files_id_fk` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `submission_files_file` ON `submission_files` (`fileId`);--> statement-breakpoint
CREATE UNIQUE INDEX `submissions_number` ON `submissions` (`issueId`,`kind`,`number`);--> statement-breakpoint
CREATE INDEX `submissions_session` ON `submissions` (`sessionId`,`turnKey`);--> statement-breakpoint
CREATE INDEX `submissions_report` ON `submissions` (`reportId`);--> statement-breakpoint
-- 1. One submission per old row, written in the order they came: by time, and at the same moment
-- the way one report applies them (artifacts, Code Review, acceptance), then as they were written.
-- An acceptance's or a Code Review's number is its round; a batch's counts the issue's batches.
-- reportId: the applied report that pointed at it, null before Reporter.
INSERT INTO `submissions` (`id`, `issueId`, `sessionId`, `kind`, `number`, `reportId`, `conclusion`, `verdict`, `confirmItems`, `title`, `turnKey`, `invalidatedAt`, `createdAt`)
SELECT `id`, `issueId`, `sessionId`, `kind`, `number`, `reportId`, `conclusion`, `verdict`, `confirmItems`, `title`, `turnKey`, `invalidatedAt`, `createdAt`
FROM (
  SELECT s.`id`, s.`issueId`, s.`sessionId`, s.`kind`, s.`round` AS `number`,
         (SELECT r.`id` FROM `session_reports` r WHERE r.`submissionId` = s.`id` OR r.`reviewSubmissionId` = s.`id` ORDER BY r.`rowid` LIMIT 1) AS `reportId`,
         s.`conclusion`, s.`verdict`, s.`confirmItems`, NULL AS `title`, s.`turnKey`, s.`invalidatedAt`, s.`createdAt`,
         CASE s.`kind` WHEN 'review' THEN 1 ELSE 2 END AS `kindOrder`, s.`rowid` AS `oldRowid`
  FROM `acceptance_submissions` s
  UNION ALL
  SELECT u.`id`, u.`issueId`, u.`sessionId`, 'artifacts',
         row_number() OVER (PARTITION BY u.`issueId` ORDER BY u.`createdAt`, u.`rowid`),
         (SELECT r.`id` FROM `session_reports` r WHERE r.`uploadId` = u.`id` ORDER BY r.`rowid` LIMIT 1),
         NULL, NULL, NULL, u.`title`, u.`turnKey`, NULL, u.`createdAt`,
         0, u.`rowid`
  FROM `artifact_uploads` u
)
ORDER BY `createdAt`, `kindOrder`, `oldRowid`;--> statement-breakpoint
-- 2. Their files, each through the file of the version it linked: the report, the old acceptance
-- plan, the evidence (not again the report or plan some old rows also listed there, each role
-- counted from 0), and a batch's artifacts in their order.
INSERT INTO `submission_files` (`submissionId`, `fileId`, `role`, `position`)
SELECT s.`id`, v.`fileId`, 'report', 0
FROM `acceptance_submissions` s JOIN `issue_item_versions` v ON v.`id` = s.`reportVersionId`;--> statement-breakpoint
INSERT INTO `submission_files` (`submissionId`, `fileId`, `role`, `position`)
SELECT s.`id`, v.`fileId`, 'acceptance_plan', 0
FROM `acceptance_submissions` s JOIN `issue_item_versions` v ON v.`id` = s.`planVersionId`;--> statement-breakpoint
INSERT INTO `submission_files` (`submissionId`, `fileId`, `role`, `position`)
SELECT f.`submissionId`, v.`fileId`, 'evidence', row_number() OVER (PARTITION BY f.`submissionId` ORDER BY f.`position`, f.`rowid`) - 1
FROM `acceptance_files` f
JOIN `acceptance_submissions` s ON s.`id` = f.`submissionId`
JOIN `issue_item_versions` v ON v.`id` = f.`versionId`
WHERE f.`versionId` IS NOT s.`reportVersionId` AND f.`versionId` IS NOT s.`planVersionId`;--> statement-breakpoint
INSERT INTO `submission_files` (`submissionId`, `fileId`, `role`, `position`)
SELECT f.`uploadId`, v.`fileId`, 'artifact', f.`position`
FROM `artifact_upload_files` f JOIN `issue_item_versions` v ON v.`id` = f.`versionId`;--> statement-breakpoint
-- 3. Not one submission, file or report link may be left behind: when a count differs the CHECK
-- fails and the whole migration is rolled back (src/db/client.ts).
CREATE TABLE `__submissions_check` (`ok` integer CHECK (`ok` = 1));--> statement-breakpoint
INSERT INTO `__submissions_check`
SELECT (SELECT count(*) FROM `submissions`) = (SELECT count(*) FROM `acceptance_submissions`) + (SELECT count(*) FROM `artifact_uploads`)
   AND (SELECT count(*) FROM `submission_files`) =
       (SELECT count(*) FROM `acceptance_files`) + (SELECT count(*) FROM `artifact_upload_files`)
     + (SELECT count(*) FROM `acceptance_submissions` WHERE `reportVersionId` IS NOT NULL)
     + (SELECT count(*) FROM `acceptance_submissions` WHERE `planVersionId` IS NOT NULL)
     - (SELECT count(*) FROM `acceptance_files` f JOIN `acceptance_submissions` s ON s.`id` = f.`submissionId`
        WHERE f.`versionId` = s.`reportVersionId` OR f.`versionId` = s.`planVersionId`)
   AND (SELECT count(*) FROM `submissions` WHERE `reportId` IS NOT NULL) =
       (SELECT count(`submissionId`) + count(`reviewSubmissionId`) + count(`uploadId`) FROM `session_reports`)
   AND NOT EXISTS (
     SELECT 1 FROM `issue_item_versions` v JOIN `issue_items` i ON i.`id` = v.`issueItemId`
     WHERE i.`type` = 'evidence'
       AND (v.`fileId` IS NULL OR NOT EXISTS (SELECT 1 FROM `submission_files` sf WHERE sf.`fileId` = v.`fileId`))
   );--> statement-breakpoint
DROP TABLE `__submissions_check`;--> statement-breakpoint
-- 4. Evidence is no item any more: its versions and items go, its files stay (step 2 links them).
-- vibench:removes-rows issue_item_versions, issue_items
DELETE FROM `issue_item_versions` WHERE `issueItemId` IN (SELECT `id` FROM `issue_items` WHERE `type` = 'evidence');--> statement-breakpoint
DELETE FROM `issue_items` WHERE `type` = 'evidence';--> statement-breakpoint
-- 5. A stored file's text is read from its bytes: its version no longer keeps a copy.
UPDATE `issue_item_versions` SET `content` = '' WHERE `fileId` IN (SELECT `id` FROM `files` WHERE `bytes` IS NOT NULL);--> statement-breakpoint
-- 6. Activities say number for round and submissionId for uploadId; a batch is artifacts_submitted.
UPDATE `issue_activities` SET `data` = json_set(json_remove(`data`, '$.round'), '$.number', json_extract(`data`, '$.round'))
WHERE `kind` IN ('acceptance_submitted', 'review_submitted') AND json_type(`data`, '$.round') IS NOT NULL;--> statement-breakpoint
UPDATE `issue_activities` SET `kind` = 'artifacts_submitted', `data` = json_set(json_remove(`data`, '$.uploadId'), '$.submissionId', json_extract(`data`, '$.uploadId'))
WHERE `kind` = 'artifacts_uploaded';--> statement-breakpoint
UPDATE `issue_activities` SET `data` = json_set(json_remove(`data`, '$.uploads'), '$.submissions', json(json_extract(`data`, '$.uploads')))
WHERE `kind` = 'agent_reply' AND json_type(`data`, '$.uploads') IS NOT NULL;--> statement-breakpoint
-- 7. Saved prompts and session templates: only the two variables are renamed.
UPDATE `prompts` SET `content` = replace(replace(`content`, '{{acceptanceRound}}', '{{acceptanceNumber}}'), '{{reviewRound}}', '{{reviewNumber}}')
WHERE instr(`content`, '{{acceptanceRound}}') > 0 OR instr(`content`, '{{reviewRound}}') > 0;--> statement-breakpoint
UPDATE `session_templates` SET `content` = replace(replace(`content`, '{{acceptanceRound}}', '{{acceptanceNumber}}'), '{{reviewRound}}', '{{reviewNumber}}')
WHERE instr(`content`, '{{acceptanceRound}}') > 0 OR instr(`content`, '{{reviewRound}}') > 0;--> statement-breakpoint
-- 8. The old tables go; session_reports is rebuilt without its three links; one name per item type.
-- vibench:removes-rows acceptance_files
DROP TABLE `acceptance_files`;--> statement-breakpoint
-- vibench:removes-rows artifact_upload_files
DROP TABLE `artifact_upload_files`;--> statement-breakpoint
-- vibench:removes-rows acceptance_submissions
DROP TABLE `acceptance_submissions`;--> statement-breakpoint
-- vibench:removes-rows artifact_uploads
DROP TABLE `artifact_uploads`;--> statement-breakpoint
CREATE TABLE `__new_session_reports` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`reporterSessionId` text NOT NULL,
	`turn` integer NOT NULL,
	`development` text,
	`acceptance` text NOT NULL,
	`verdict` text,
	`confirmItems` text,
	`conclusion` text NOT NULL,
	`title` text,
	`sessionTitle` text,
	`summaryPath` text,
	`status` text NOT NULL,
	`outcome` text,
	`followUp` text,
	`followUpAt` text,
	`createdAt` text NOT NULL,
	`appliedAt` text,
	CONSTRAINT `fk_session_reports_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_session_reports_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_session_reports_reporterSessionId_sessions_id_fk` FOREIGN KEY (`reporterSessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_session_reports`(`id`, `issueId`, `sessionId`, `reporterSessionId`, `turn`, `development`, `acceptance`, `verdict`, `confirmItems`, `conclusion`, `title`, `sessionTitle`, `summaryPath`, `status`, `outcome`, `followUp`, `followUpAt`, `createdAt`, `appliedAt`)
SELECT `id`, `issueId`, `sessionId`, `reporterSessionId`, `turn`, `development`, `acceptance`, `verdict`, `confirmItems`, `conclusion`, `title`, `sessionTitle`, `summaryPath`, `status`, `outcome`, `followUp`, `followUpAt`, `createdAt`, `appliedAt`
FROM `session_reports` ORDER BY `rowid`;--> statement-breakpoint
DROP TABLE `session_reports`;--> statement-breakpoint
ALTER TABLE `__new_session_reports` RENAME TO `session_reports`;--> statement-breakpoint
CREATE INDEX `session_reports_reporter` ON `session_reports` (`reporterSessionId`,`status`);--> statement-breakpoint
CREATE INDEX `session_reports_subject` ON `session_reports` (`sessionId`,`turn`);--> statement-breakpoint
DROP INDEX `issue_items_name`;--> statement-breakpoint
CREATE UNIQUE INDEX `issue_items_name` ON `issue_items` (`issueId`,`type`,`name`);
