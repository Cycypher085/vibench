CREATE TABLE `claude_runtime_settings` (
	`userId` text PRIMARY KEY,
	`settings` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_claude_runtime_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `claudeRuntimeOverride` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `claudeRuntime` text;