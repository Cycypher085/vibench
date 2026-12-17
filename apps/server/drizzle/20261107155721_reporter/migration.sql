CREATE TABLE `session_report_files` (
	`reportId` text NOT NULL,
	`position` integer NOT NULL,
	`role` text NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`modifiedAt` text,
	`bytes` blob,
	CONSTRAINT `session_report_files_pk` PRIMARY KEY(`reportId`, `position`),
	CONSTRAINT `fk_session_report_files_reportId_session_reports_id_fk` FOREIGN KEY (`reportId`) REFERENCES `session_reports`(`id`)
);
--> statement-breakpoint
CREATE TABLE `session_reports` (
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
	`submissionId` text,
	`reviewSubmissionId` text,
	`uploadId` text,
	`createdAt` text NOT NULL,
	`appliedAt` text,
	CONSTRAINT `fk_session_reports_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_session_reports_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_session_reports_reporterSessionId_sessions_id_fk` FOREIGN KEY (`reporterSessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_session_reports_submissionId_acceptance_submissions_id_fk` FOREIGN KEY (`submissionId`) REFERENCES `acceptance_submissions`(`id`),
	CONSTRAINT `fk_session_reports_reviewSubmissionId_acceptance_submissions_id_fk` FOREIGN KEY (`reviewSubmissionId`) REFERENCES `acceptance_submissions`(`id`),
	CONSTRAINT `fk_session_reports_uploadId_artifact_uploads_id_fk` FOREIGN KEY (`uploadId`) REFERENCES `artifact_uploads`(`id`)
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `acceptanceMode` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `reportStatus` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `reportError` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `reportTurn` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `subjectSessionId` text REFERENCES sessions(id);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_acceptance_submissions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`round` integer NOT NULL,
	`kind` text DEFAULT 'acceptance' NOT NULL,
	`verdict` text,
	`planVersionId` text,
	`reportVersionId` text,
	`conclusion` text,
	`confirmItems` text,
	`createdAt` text NOT NULL,
	`settledAt` text,
	`turnKey` integer DEFAULT 0 NOT NULL,
	`invalidatedAt` text,
	CONSTRAINT `fk_acceptance_submissions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_acceptance_submissions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_acceptance_submissions_planVersionId_issue_item_versions_id_fk` FOREIGN KEY (`planVersionId`) REFERENCES `issue_item_versions`(`id`),
	CONSTRAINT `fk_acceptance_submissions_reportVersionId_issue_item_versions_id_fk` FOREIGN KEY (`reportVersionId`) REFERENCES `issue_item_versions`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_acceptance_submissions`(`id`, `issueId`, `sessionId`, `round`, `kind`, `verdict`, `planVersionId`, `reportVersionId`, `createdAt`, `settledAt`, `turnKey`, `invalidatedAt`) SELECT `id`, `issueId`, `sessionId`, `round`, `kind`, `verdict`, `planVersionId`, `reportVersionId`, `createdAt`, `settledAt`, `turnKey`, `invalidatedAt` FROM `acceptance_submissions`;--> statement-breakpoint
DROP TABLE `acceptance_submissions`;--> statement-breakpoint
ALTER TABLE `__new_acceptance_submissions` RENAME TO `acceptance_submissions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `acceptance_submissions_round` ON `acceptance_submissions` (`issueId`,`kind`,`round`);--> statement-breakpoint
CREATE INDEX `acceptance_submissions_session` ON `acceptance_submissions` (`sessionId`);--> statement-breakpoint
CREATE INDEX `session_reports_reporter` ON `session_reports` (`reporterSessionId`,`status`);--> statement-breakpoint
CREATE INDEX `session_reports_subject` ON `session_reports` (`sessionId`,`turn`);--> statement-breakpoint
ALTER TABLE `issues` DROP COLUMN `autoAcceptance`;--> statement-breakpoint
ALTER TABLE `issues` DROP COLUMN `followUpRequest`;
--> statement-breakpoint
DROP INDEX `issue_items_name`;
--> statement-breakpoint
CREATE UNIQUE INDEX `issue_items_name` ON `issue_items` (`issueId`, `type`, `name`) WHERE `type` <> 'evidence';
--> statement-breakpoint
UPDATE sessions SET summaryStatus='failed', summaryError='Vibench 升级，查找中断了' WHERE summaryStatus='locating';
--> statement-breakpoint
UPDATE sessions SET summarySideSessionId=NULL, acceptancePlanVersionId=NULL;
--> statement-breakpoint
UPDATE acceptance_submissions SET invalidatedAt=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE settledAt IS NULL AND invalidatedAt IS NULL;
--> statement-breakpoint
-- vibench:removes-rows prompts
DELETE FROM prompts WHERE key IN ('summary_locator','self_acceptance','acceptance','review');
--> statement-breakpoint
-- vibench:removes-rows side_agent_settings
DELETE FROM side_agent_settings;
