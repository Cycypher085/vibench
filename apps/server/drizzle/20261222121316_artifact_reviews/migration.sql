CREATE TABLE `crd_reviews` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`request_entry` integer,
	`state_entry` integer NOT NULL,
	CONSTRAINT `crd_reviews_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
ALTER TABLE `crd_artifacts` ADD `for_user` text;--> statement-breakpoint
CREATE INDEX `crd_reviews_waiting` ON `crd_reviews` (`coordinator_id`) WHERE state = 'waiting';