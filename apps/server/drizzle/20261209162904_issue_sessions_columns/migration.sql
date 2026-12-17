ALTER TABLE `as_replica_sessions` ADD `policy` text DEFAULT '{"afterHalt":"resume","tasks":null}' NOT NULL;--> statement-breakpoint
ALTER TABLE `as_replica_sessions` ADD `compacting` text;--> statement-breakpoint
ALTER TABLE `as_replica_sessions` ADD `background_wait_since` text;--> statement-breakpoint
ALTER TABLE `as_replica_sessions` ADD `background_stop` text;--> statement-breakpoint
ALTER TABLE `as_replica_sessions` ADD `observed_model` text;--> statement-breakpoint
ALTER TABLE `as_replica_sync` ADD `policy` text;--> statement-breakpoint
CREATE INDEX `as_replica_items_request` ON `as_replica_items` (`session_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `as_replica_items_tool_use` ON `as_replica_items` (`session_id`,`tool_use_id`);