ALTER TABLE `crd_reply_files` ADD `artifact_version` integer;--> statement-breakpoint
CREATE TABLE `__new_crd_artifacts` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`version` integer NOT NULL,
	`cleared_at` text,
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
	CONSTRAINT `crd_artifacts_pk` PRIMARY KEY(`coordinator_id`, `n`, `version`)
);
--> statement-breakpoint
INSERT INTO `__new_crd_artifacts`(`coordinator_id`, `n`, `version`, `worker`, `session_id`, `turn`, `entry`, `title`, `path`, `name`, `mime`, `size`, `sha256`, `file_id`, `created_at`) SELECT `coordinator_id`, `n`, 1, `worker`, `session_id`, `turn`, `entry`, `title`, `path`, `name`, `mime`, `size`, `sha256`, `file_id`, `created_at` FROM `crd_artifacts`;--> statement-breakpoint
DROP TABLE `crd_artifacts`;--> statement-breakpoint
ALTER TABLE `__new_crd_artifacts` RENAME TO `crd_artifacts`;--> statement-breakpoint
CREATE INDEX `crd_artifacts_path` ON `crd_artifacts` (`coordinator_id`,`path`);--> statement-breakpoint
UPDATE crd_reply_files SET artifact_version = 1 WHERE artifact IS NOT NULL;
