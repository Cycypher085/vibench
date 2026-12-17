CREATE TABLE `issue_queue` (
	`issueId` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`deviceId` text NOT NULL,
	`cwd` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`userId` text NOT NULL,
	`createdAt` text NOT NULL,
	`failedAt` text,
	`failure` text,
	CONSTRAINT `fk_issue_queue_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `autoMerge` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `mainReleasedAt` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `mainReclaimedAt` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `writesCode` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `issue_queue_place` ON `issue_queue` (`deviceId`,`cwd`,`createdAt`);--> statement-breakpoint
UPDATE `sessions` SET `writesCode` = 1 WHERE `planMode` = 0 AND (`source` IN ('execute', 'acceptance', 'merge') OR (`source` = 'start' AND `purpose` = 'default'));
