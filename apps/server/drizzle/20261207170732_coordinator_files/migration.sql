CREATE TABLE `coordinator_files` (
	`id` text PRIMARY KEY,
	`coordinatorId` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`bytes` blob NOT NULL,
	`createdAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `crd_artifacts` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`worker` text NOT NULL,
	`session_id` text NOT NULL,
	`turn` integer,
	`entry` integer NOT NULL,
	`title` text NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`file_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_artifacts_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_attachments` (
	`coordinator_id` text NOT NULL,
	`entry` integer NOT NULL,
	`file_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`path` text,
	`delivered_at` text,
	CONSTRAINT `crd_attachments_pk` PRIMARY KEY(`coordinator_id`, `entry`, `file_id`)
);
--> statement-breakpoint
CREATE TABLE `crd_reply_files` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`entry` integer NOT NULL,
	`path` text NOT NULL,
	`artifact` integer,
	CONSTRAINT `crd_reply_files_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
ALTER TABLE `crd_entries` ADD `held` text;--> statement-breakpoint
ALTER TABLE `crd_entries` ADD `held_detail` text;--> statement-breakpoint
ALTER TABLE `crd_entries` ADD `files_checked_at` text;--> statement-breakpoint
CREATE INDEX `coordinator_files_coordinator` ON `coordinator_files` (`coordinatorId`);--> statement-breakpoint
CREATE INDEX `crd_artifacts_path` ON `crd_artifacts` (`coordinator_id`,`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `crd_reply_files_entry_path` ON `crd_reply_files` (`coordinator_id`,`entry`,`path`);--> statement-breakpoint
-- Replies written before API 92 have no paths to look up: they do not hold the Thread's stableSeq (B4).
UPDATE `crd_entries` SET `files_checked_at` = `at` WHERE `kind` = 'worker.turn_end';
