CREATE TABLE `crd_assignments` (
	`coordinator_id` text NOT NULL,
	`task` integer NOT NULL,
	`worker` text NOT NULL,
	`entry` integer NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT `crd_assignments_pk` PRIMARY KEY(`coordinator_id`, `task`, `worker`, `entry`)
);
--> statement-breakpoint
CREATE TABLE `crd_batch_attempts` (
	`coordinator_id` text NOT NULL,
	`batch` integer NOT NULL,
	`n` integer NOT NULL,
	`router_session` integer,
	`input_item` integer,
	`text` text NOT NULL,
	`via` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`outcome` text,
	`saw_turn_end` integer DEFAULT false NOT NULL,
	`reason` text,
	`error` text,
	CONSTRAINT `crd_batch_attempts_pk` PRIMARY KEY(`coordinator_id`, `batch`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_batches` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`created_at` text NOT NULL,
	`state` text NOT NULL,
	`through_entry` integer NOT NULL,
	`text` text NOT NULL,
	CONSTRAINT `crd_batches_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_coordinators` (
	`id` text PRIMARY KEY,
	`host_tag` text NOT NULL,
	`created_by` text NOT NULL,
	`device_id` text NOT NULL,
	`cwd` text NOT NULL,
	`status` text NOT NULL,
	`title` text,
	`title_set_by` text,
	`router_mode` text NOT NULL,
	`features` text NOT NULL,
	`defaults` text NOT NULL,
	`goal` text,
	`summary` text,
	`next` text,
	`status_updated_at` text,
	`router_state` text NOT NULL,
	`router_reason` text,
	`router_state_since` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `crd_decisions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`chose` text NOT NULL,
	`why` text NOT NULL,
	`by` text NOT NULL,
	`links` text NOT NULL,
	`created_entry` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_decisions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_entries` (
	`coordinator_id` text NOT NULL,
	`seq` integer NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`from` text NOT NULL,
	`to` text,
	`expects` text,
	`links` text NOT NULL,
	`content` text NOT NULL,
	`in_batch` integer,
	`by_batch` integer,
	`by_attempt` integer,
	`input_session` text,
	`input_item` integer,
	`session_id` text,
	`turn` integer,
	`rejected` integer DEFAULT false NOT NULL,
	`source` text,
	CONSTRAINT `crd_entries_pk` PRIMARY KEY(`coordinator_id`, `seq`)
);
--> statement-breakpoint
CREATE TABLE `crd_flags` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`title` text NOT NULL,
	`impact` text NOT NULL,
	`blocking` integer NOT NULL,
	`blocking_since` text,
	`state` text,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`links` text NOT NULL,
	`created_entry` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_flags_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_router_sessions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`session_id` text NOT NULL,
	`mode` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	CONSTRAINT `crd_router_sessions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_tasks` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`parent` integer,
	`depends_on` text NOT NULL,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`note` text,
	`created_by` text NOT NULL,
	`created_entry` integer NOT NULL,
	`approval_entry` integer,
	`dropped_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_tasks_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_worker_sessions` (
	`coordinator_id` text NOT NULL,
	`name` text NOT NULL,
	`n` integer NOT NULL,
	`session_id` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	CONSTRAINT `crd_worker_sessions_pk` PRIMARY KEY(`coordinator_id`, `name`, `n`)
);
--> statement-breakpoint
CREATE TABLE `crd_workers` (
	`coordinator_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`charter` text NOT NULL,
	`cwd` text NOT NULL,
	`agent` text NOT NULL,
	`model` text,
	`effort` text,
	`can_write_tasks` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	CONSTRAINT `crd_workers_pk` PRIMARY KEY(`coordinator_id`, `name`)
);
--> statement-breakpoint
CREATE INDEX `crd_batch_attempts_open` ON `crd_batch_attempts` (`coordinator_id`,`ended_at`);--> statement-breakpoint
CREATE INDEX `crd_coordinators_status` ON `crd_coordinators` (`status`,`router_state`);--> statement-breakpoint
CREATE INDEX `crd_entries_batch` ON `crd_entries` (`coordinator_id`,`in_batch`);--> statement-breakpoint
CREATE INDEX `crd_entries_by_batch` ON `crd_entries` (`coordinator_id`,`by_batch`);--> statement-breakpoint
CREATE INDEX `crd_entries_input` ON `crd_entries` (`input_session`,`input_item`);--> statement-breakpoint
CREATE UNIQUE INDEX `crd_router_sessions_session` ON `crd_router_sessions` (`session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `crd_worker_sessions_session` ON `crd_worker_sessions` (`session_id`);