ALTER TABLE `crd_entries` ADD `send_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `crd_entries_send` ON `crd_entries` (`coordinator_id`,`send_id`) WHERE ("crd_entries"."send_id" is not null);