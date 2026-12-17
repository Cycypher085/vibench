CREATE TABLE `crd_read_marks` (
	`coordinator_id` text NOT NULL,
	`user` text NOT NULL,
	`seq` integer NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_read_marks_pk` PRIMARY KEY(`coordinator_id`, `user`)
);
--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `settled_reply` text;