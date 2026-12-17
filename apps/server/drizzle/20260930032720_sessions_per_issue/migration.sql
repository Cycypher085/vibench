-- An issue gets a second session when its plan is executed (kb/plans/2026-09-30-plan-review.md).
-- The UNIQUE on issueId is part of CREATE TABLE and SQLite cannot drop it, so the table is rebuilt.
-- Foreign keys are off while this runs, src/db/client.ts sees to it: with them on, DROP TABLE
-- sessions would first delete every row of session_events and session_items (ON DELETE CASCADE).
-- A PRAGMA here would do nothing, drizzle runs the migration inside a transaction.
CREATE TABLE `__new_sessions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`previousSessionId` text,
	`deviceId` text NOT NULL,
	`role` text NOT NULL,
	`cwd` text NOT NULL,
	`prompt` text NOT NULL,
	`planMode` integer NOT NULL,
	`claudeSessionId` text,
	`transcriptPath` text,
	`status` text NOT NULL,
	`turnActive` integer DEFAULT false NOT NULL,
	`backgroundTasks` integer DEFAULT 0 NOT NULL,
	`interruptPending` integer DEFAULT false NOT NULL,
	`lastSeq` integer DEFAULT 0 NOT NULL,
	`endReason` text,
	`exitCode` integer,
	`errorMessage` text,
	`errorDetail` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`startedAt` text,
	`endedAt` text,
	CONSTRAINT `fk_sessions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_sessions_previousSessionId_sessions_id_fk` FOREIGN KEY (`previousSessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_sessions_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
-- Every column of the old table. The two new ones stay NULL.
INSERT INTO `__new_sessions`(`id`, `issueId`, `deviceId`, `role`, `cwd`, `prompt`, `planMode`, `claudeSessionId`, `status`, `turnActive`, `backgroundTasks`, `interruptPending`, `lastSeq`, `endReason`, `exitCode`, `errorMessage`, `errorDetail`, `createdAt`, `updatedAt`, `startedAt`, `endedAt`) SELECT `id`, `issueId`, `deviceId`, `role`, `cwd`, `prompt`, `planMode`, `claudeSessionId`, `status`, `turnActive`, `backgroundTasks`, `interruptPending`, `lastSeq`, `endReason`, `exitCode`, `errorMessage`, `errorDetail`, `createdAt`, `updatedAt`, `startedAt`, `endedAt` FROM `sessions`;
--> statement-breakpoint
DROP TABLE `sessions`;
--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;
--> statement-breakpoint
CREATE INDEX `sessions_issue` ON `sessions` (`issueId`,`createdAt`);
