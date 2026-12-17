-- Sessions get a name, a title, a source, a session note and a turn count, and phase goes
-- (kb/plans/2026-10-23-session-naming-spec.md, 数据变动). SQLite cannot add a NOT NULL column
-- without a default to a table that has rows, so the table is rebuilt and the new columns are
-- filled from what is there. Foreign keys are off while this runs, src/db/client.ts sees to it:
-- with them on, DROP TABLE sessions would first delete every row of session_events and
-- session_items (ON DELETE CASCADE). A PRAGMA here would do nothing, drizzle runs the migration
-- inside a transaction.
CREATE TABLE `session_templates` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`title` text NOT NULL,
	`sessionName` text NOT NULL,
	`content` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_session_templates_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_templates_title` ON `session_templates` (`userId`,`title`);
--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`systemAppend` text,
	`deliveryBranch` text,
	`deliveryCommit` text,
	`deliveryCommittedAt` text,
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`previousSessionId` text,
	`deviceId` text NOT NULL,
	`role` text NOT NULL,
	`cwd` text NOT NULL,
	`prompt` text NOT NULL,
	`planMode` integer NOT NULL,
	`name` text NOT NULL,
	`title` text,
	`source` text NOT NULL,
	`sessionNote` text,
	`agent` text DEFAULT 'claude' NOT NULL,
	`model` text,
	`effort` text,
	`observedModel` text,
	`agentSessionId` text,
	`transcriptPath` text,
	`status` text NOT NULL,
	`turnActive` integer DEFAULT false NOT NULL,
	`backgroundTasks` integer DEFAULT 0 NOT NULL,
	`interruptPending` integer DEFAULT false NOT NULL,
	`rateLimit` text,
	`usageLimit` text,
	`autoResume` text,
	`autoResumedAt` text,
	`lastSeq` integer DEFAULT 0 NOT NULL,
	`turnCount` integer DEFAULT 0 NOT NULL,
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
-- Every column of the old table but phase. name: what the session was shown as, its phase (merge)
-- or else planning or execution by its plan mode. source: merge for a merge session, execute for a
-- session a plan's version names as the one that carried it out, start for the rest. turnCount: its
-- turn_end items. title and sessionNote stay NULL.
INSERT INTO `__new_sessions`(`systemAppend`, `deliveryBranch`, `deliveryCommit`, `deliveryCommittedAt`, `id`, `issueId`, `previousSessionId`, `deviceId`, `role`, `cwd`, `prompt`, `planMode`, `agent`, `model`, `effort`, `observedModel`, `agentSessionId`, `transcriptPath`, `status`, `turnActive`, `backgroundTasks`, `interruptPending`, `rateLimit`, `usageLimit`, `autoResume`, `autoResumedAt`, `lastSeq`, `endReason`, `exitCode`, `errorMessage`, `errorDetail`, `createdAt`, `updatedAt`, `startedAt`, `endedAt`, `name`, `source`, `turnCount`) SELECT `systemAppend`, `deliveryBranch`, `deliveryCommit`, `deliveryCommittedAt`, `id`, `issueId`, `previousSessionId`, `deviceId`, `role`, `cwd`, `prompt`, `planMode`, `agent`, `model`, `effort`, `observedModel`, `agentSessionId`, `transcriptPath`, `status`, `turnActive`, `backgroundTasks`, `interruptPending`, `rateLimit`, `usageLimit`, `autoResume`, `autoResumedAt`, `lastSeq`, `endReason`, `exitCode`, `errorMessage`, `errorDetail`, `createdAt`, `updatedAt`, `startedAt`, `endedAt`, COALESCE(`phase`, CASE WHEN `planMode` THEN 'planning' ELSE 'execution' END), CASE WHEN `phase` = 'merge' THEN 'merge' WHEN `id` IN (SELECT `executionSessionId` FROM `issue_item_versions` WHERE `executionSessionId` IS NOT NULL) THEN 'execute' ELSE 'start' END, (SELECT count(*) FROM `session_items` WHERE `session_items`.`sessionId` = `sessions`.`id` AND `session_items`.`kind` = 'turn_end') FROM `sessions`;
--> statement-breakpoint
DROP TABLE `sessions`;
--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;
--> statement-breakpoint
CREATE INDEX `sessions_issue` ON `sessions` (`issueId`,`createdAt`);
