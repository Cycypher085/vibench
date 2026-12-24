ALTER TABLE `crd_flags` ADD `check_muted_until` text;--> statement-breakpoint
ALTER TABLE `crd_flags` ADD `check_mute_reason` text;--> statement-breakpoint
ALTER TABLE `crd_tasks` ADD `check_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_tasks` ADD `check_at` text;--> statement-breakpoint
ALTER TABLE `crd_tasks` ADD `check_muted_until` text;--> statement-breakpoint
ALTER TABLE `crd_tasks` ADD `check_mute_reason` text;