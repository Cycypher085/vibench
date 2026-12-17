CREATE TABLE `devices` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`version` text NOT NULL,
	`os` text NOT NULL,
	`arch` text NOT NULL,
	`claudePath` text,
	`claudeVersion` text,
	`createdAt` text NOT NULL,
	`lastConnectedAt` text,
	`lastDisconnectedAt` text
);
--> statement-breakpoint
CREATE TABLE `issue_dependencies` (
	`issueId` text NOT NULL,
	`dependsOnIssueId` text NOT NULL,
	CONSTRAINT `issue_dependencies_pk` PRIMARY KEY(`issueId`, `dependsOnIssueId`),
	CONSTRAINT `fk_issue_dependencies_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_issue_dependencies_dependsOnIssueId_issues_id_fk` FOREIGN KEY (`dependsOnIssueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
CREATE TABLE `issues` (
	`id` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`planMode` integer NOT NULL,
	`workspace` text NOT NULL,
	`acceptanceCriteria` text,
	`status` text NOT NULL,
	`errorText` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issues_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`)
);
--> statement-breakpoint
CREATE TABLE `logins` (
	`tokenHash` text PRIMARY KEY,
	`userId` text NOT NULL,
	`createdAt` text NOT NULL,
	`lastSeenAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	CONSTRAINT `fk_logins_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY,
	`deviceId` text NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`currentBranch` text,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_projects_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `session_events` (
	`sessionId` text NOT NULL,
	`seq` integer NOT NULL,
	`name` text NOT NULL,
	`ts` text NOT NULL,
	`payload` text NOT NULL,
	`receivedAt` text NOT NULL,
	CONSTRAINT `session_events_pk` PRIMARY KEY(`sessionId`, `seq`),
	CONSTRAINT `fk_session_events_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `session_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`sessionId` text NOT NULL,
	`seq` integer,
	`kind` text NOT NULL,
	`toolUseId` text,
	`requestId` text,
	`data` text NOT NULL,
	`detail` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_session_items_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL UNIQUE,
	`deviceId` text NOT NULL,
	`role` text NOT NULL,
	`cwd` text NOT NULL,
	`prompt` text NOT NULL,
	`planMode` integer NOT NULL,
	`claudeSessionId` text,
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
	CONSTRAINT `fk_sessions_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY,
	`username` text NOT NULL UNIQUE,
	`passwordHash` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `issues_project` ON `issues` (`projectId`,`createdAt`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_device_path` ON `projects` (`deviceId`,`path`);--> statement-breakpoint
CREATE INDEX `session_items_session` ON `session_items` (`sessionId`,`id`);--> statement-breakpoint
CREATE INDEX `session_items_tool_use` ON `session_items` (`sessionId`,`toolUseId`);--> statement-breakpoint
CREATE INDEX `session_items_request` ON `session_items` (`sessionId`,`requestId`);