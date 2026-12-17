ALTER TABLE `as_sessions` ADD `policy` text DEFAULT '{"afterHalt":"resume","tasks":null}' NOT NULL;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `compacting` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `background_wait_since` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `background_stop` text;--> statement-breakpoint
ALTER TABLE `as_sessions` ADD `observed_model` text;--> statement-breakpoint
ALTER TABLE `as_secrets` ADD `cli` text;--> statement-breakpoint
ALTER TABLE `as_sync` ADD `detached_at` text;