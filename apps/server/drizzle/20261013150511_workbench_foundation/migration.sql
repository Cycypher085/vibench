CREATE TABLE `issue_activities` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`kind` text NOT NULL,
	`sessionId` text,
	`sessionItemId` integer,
	`data` text NOT NULL,
	`attentionSince` text,
	`attentionUntil` text,
	`attentionOutcome` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_activities_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_activities_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_issue_activities_sessionItemId_session_items_id_fk` FOREIGN KEY (`sessionItemId`) REFERENCES `session_items`(`id`)
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `attentionReason` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `attentionSince` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `attentionActivityId` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `attentionNote` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `shelvedReason` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `shelvedAt` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `endedAt` text;--> statement-breakpoint
CREATE INDEX `issue_activities_issue` ON `issue_activities` (`issueId`,`createdAt`);