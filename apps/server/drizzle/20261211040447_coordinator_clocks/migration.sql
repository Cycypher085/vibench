CREATE TABLE `crd_reminders` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`due_at` text NOT NULL,
	`text` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`settled_at` text,
	CONSTRAINT `crd_reminders_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `quiet_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `quiet_next_at` text;--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `quiet_entry` integer;--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `reopened_at` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `stall_key` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `stall_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `stall_next_at` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `idle_reminded_for` text;--> statement-breakpoint
CREATE INDEX `crd_reminders_due` ON `crd_reminders` (`coordinator_id`,`status`,`due_at`);