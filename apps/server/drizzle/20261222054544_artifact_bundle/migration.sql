CREATE TABLE `crd_artifact_files` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`version` integer NOT NULL,
	`rel_path` text NOT NULL,
	`file_id` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	CONSTRAINT `crd_artifact_files_pk` PRIMARY KEY(`coordinator_id`, `n`, `version`, `rel_path`)
);
--> statement-breakpoint
ALTER TABLE `crd_artifacts` ADD `bundle_sha256` text;--> statement-breakpoint
ALTER TABLE `crd_artifacts` ADD `bundle_size` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `crd_artifact_files_file_id` ON `crd_artifact_files` (`file_id`);