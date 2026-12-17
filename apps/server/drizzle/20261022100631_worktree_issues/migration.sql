CREATE TABLE `issue_worktrees` (
	`issueId` text PRIMARY KEY,
	`deviceId` text NOT NULL,
	`path` text NOT NULL,
	`branch` text NOT NULL,
	`target` text NOT NULL,
	`baseCommit` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`recycledAt` text,
	`branchDeleted` integer,
	`preservedPath` text,
	`observation` text,
	`problem` text,
	CONSTRAINT `fk_issue_worktrees_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_worktrees_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `prompts` (
	`userId` text NOT NULL,
	`key` text NOT NULL,
	`content` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `prompts_pk` PRIMARY KEY(`userId`, `key`),
	CONSTRAINT `fk_prompts_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `sessions` ADD `phase` text;