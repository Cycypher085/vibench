CREATE TABLE `crd_notices` (
	`coordinator_id` text NOT NULL,
	`id` integer NOT NULL,
	`event` text NOT NULL,
	`ref` text NOT NULL,
	`occurrence` integer NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_notices_pk` PRIMARY KEY(`coordinator_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `crd_questions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`question` text NOT NULL,
	`impact` text NOT NULL,
	`options` text NOT NULL,
	`recommend` text NOT NULL,
	`for_worker` text,
	`links` text NOT NULL,
	`asked_entry` integer NOT NULL,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`answer` text,
	`answered_by` text,
	`cancelled_by` text,
	`cancel_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_questions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `crd_notices_occurrence` ON `crd_notices` (`coordinator_id`,`event`,`ref`,`occurrence`);--> statement-breakpoint
CREATE INDEX `crd_questions_worker` ON `crd_questions` (`coordinator_id`,`for_worker`,`status`,`created_at`);