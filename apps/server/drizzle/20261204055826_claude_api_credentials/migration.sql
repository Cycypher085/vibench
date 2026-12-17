CREATE TABLE `claude_api_credentials` (
	`userId` text PRIMARY KEY,
	`apiKeyEncrypted` text NOT NULL,
	`keyPreview` text NOT NULL,
	`balanceLowAt` text,
	`balanceHealthyAt` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_claude_api_credentials_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `follow_up_agent_settings` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `execute_provider` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `verificationProvider` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `reviewProvider` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `mergeProvider` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `authSource` text;--> statement-breakpoint
ALTER TABLE `side_agent_settings` ADD `provider` text;