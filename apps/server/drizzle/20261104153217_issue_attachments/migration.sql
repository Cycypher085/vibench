CREATE TABLE `attachment_uploads` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`bytes` blob NOT NULL,
	`width` integer,
	`height` integer,
	`createdAt` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `issue_item_files` ADD `width` integer;--> statement-breakpoint
ALTER TABLE `issue_item_files` ADD `height` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `promptImages` text;