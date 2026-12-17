ALTER TABLE `as_sessions` ADD `auto_input` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `recovering` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `start_kind` text DEFAULT 'first' NOT NULL;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `recover` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `resumed_at` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `recovery_failed` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `usage` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `offline` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `wait_seq` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `release` text;--> statement-breakpoint
CREATE INDEX `as_sessions_recovering` ON `as_sessions` (`device_id`,`recovering`);