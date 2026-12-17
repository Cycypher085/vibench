CREATE TABLE `removed_plan_requests` (
	`sessionId` text NOT NULL,
	`requestId` text NOT NULL,
	`removedAt` text NOT NULL,
	CONSTRAINT `removed_plan_requests_pk` PRIMARY KEY(`sessionId`, `requestId`)
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_issue_activities` (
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
	CONSTRAINT `fk_issue_activities_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_issue_activities`(`id`, `issueId`, `kind`, `sessionId`, `sessionItemId`, `data`, `attentionSince`, `attentionUntil`, `attentionOutcome`, `createdAt`, `updatedAt`) SELECT `id`, `issueId`, `kind`, `sessionId`, `sessionItemId`, `data`, `attentionSince`, `attentionUntil`, `attentionOutcome`, `createdAt`, `updatedAt` FROM `issue_activities`;--> statement-breakpoint
DROP TABLE `issue_activities`;--> statement-breakpoint
ALTER TABLE `__new_issue_activities` RENAME TO `issue_activities`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_session_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`sessionId` text NOT NULL,
	`seq` integer,
	`kind` text NOT NULL,
	`toolUseId` text,
	`requestId` text,
	`data` text NOT NULL,
	`detail` text,
	`issueItemVersionId` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_session_items_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_session_items`(`id`, `sessionId`, `seq`, `kind`, `toolUseId`, `requestId`, `data`, `detail`, `issueItemVersionId`, `createdAt`, `updatedAt`) SELECT `id`, `sessionId`, `seq`, `kind`, `toolUseId`, `requestId`, `data`, `detail`, `issueItemVersionId`, `createdAt`, `updatedAt` FROM `session_items`;--> statement-breakpoint
-- The rebuilt table goes on numbering where the old one was: an item id is never used again.
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_session_items', 0 WHERE NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = '__new_session_items');--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = (SELECT max(`seq`) FROM `sqlite_sequence` WHERE `name` IN ('session_items', '__new_session_items')) WHERE `name` = '__new_session_items';--> statement-breakpoint
DROP TABLE `session_items`;--> statement-breakpoint
ALTER TABLE `__new_session_items` RENAME TO `session_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `issue_activities_issue` ON `issue_activities` (`issueId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `session_items_session` ON `session_items` (`sessionId`,`id`);--> statement-breakpoint
CREATE INDEX `session_items_tool_use` ON `session_items` (`sessionId`,`toolUseId`);--> statement-breakpoint
CREATE INDEX `session_items_request` ON `session_items` (`sessionId`,`requestId`);--> statement-breakpoint
CREATE INDEX `session_items_continuation` ON `session_items` (`sessionId`,`id`) WHERE "session_items"."kind" IN ('user_message', 'session_started', 'session_interrupted', 'session_ended');