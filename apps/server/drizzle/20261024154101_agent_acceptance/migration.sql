CREATE TABLE `acceptance_submissions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL UNIQUE,
	`round` integer NOT NULL,
	`verdict` text NOT NULL,
	`reportVersionId` text NOT NULL,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_acceptance_submissions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_acceptance_submissions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_acceptance_submissions_reportVersionId_issue_item_versions_id_fk` FOREIGN KEY (`reportVersionId`) REFERENCES `issue_item_versions`(`id`)
);
--> statement-breakpoint
CREATE TABLE `issue_item_files` (
	`versionId` text PRIMARY KEY,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`bytes` blob NOT NULL,
	CONSTRAINT `fk_issue_item_files_versionId_issue_item_versions_id_fk` FOREIGN KEY (`versionId`) REFERENCES `issue_item_versions`(`id`)
);
--> statement-breakpoint
ALTER TABLE `issue_items` ADD `name` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `autoAcceptance` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `acceptanceAgent` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `acceptanceModel` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `acceptanceEffort` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `acceptanceRequest` text;--> statement-breakpoint
CREATE UNIQUE INDEX `acceptance_submissions_round` ON `acceptance_submissions` (`issueId`,`round`);--> statement-breakpoint
CREATE UNIQUE INDEX `issue_items_name` ON `issue_items` (`issueId`,`type`,`name`);