ALTER TABLE `as_sessions` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `auth_source` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `claude_credential_user_id` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `claude_credential_version` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `provider` text;