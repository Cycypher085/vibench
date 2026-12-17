CREATE TABLE `side_agent_settings` (
	`userId` text PRIMARY KEY,
	`agent` text NOT NULL,
	`model` text NOT NULL,
	`effort` text,
	CONSTRAINT `fk_side_agent_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `sessions` ADD `summary` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summaryPath` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summaryStatus` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summaryError` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summaryReadAt` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summaryTruncated` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `summarySideSessionId` text REFERENCES sessions(id);