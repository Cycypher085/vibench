ALTER TABLE `crd_workers` ADD `wait_checked_at` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `wait_count` integer DEFAULT 0 NOT NULL;