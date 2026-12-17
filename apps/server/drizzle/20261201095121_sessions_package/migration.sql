CREATE TABLE `as_events` (
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`name` text NOT NULL,
	`payload` text NOT NULL,
	`at` text NOT NULL,
	`problem` text,
	CONSTRAINT `as_events_pk` PRIMARY KEY(`session_id`, `seq`)
);
--> statement-breakpoint
CREATE TABLE `as_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`seq` integer,
	`ord` integer,
	`kind` text NOT NULL,
	`tool_use_id` text,
	`request_id` text,
	`data` text NOT NULL,
	`detail` text,
	`delivery` text,
	`input_uuid` text,
	`sent_at` text,
	`turn` integer,
	`turn_inferred` integer DEFAULT false NOT NULL,
	`turn_unknown` integer DEFAULT false NOT NULL,
	`origin` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`state` text NOT NULL,
	`hold_until` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_sessions` (
	`id` text PRIMARY KEY,
	`owner` text NOT NULL,
	`device_id` text NOT NULL,
	`cwd` text NOT NULL,
	`agent` text NOT NULL,
	`model` text,
	`effort` text,
	`launch` text NOT NULL,
	`observe_git` integer NOT NULL,
	`agent_session_id` text,
	`transcript_path` text,
	`status` text NOT NULL,
	`end_reason` text,
	`error` text,
	`ended_at` text,
	`dead` integer DEFAULT false NOT NULL,
	`run_seq` integer DEFAULT 0 NOT NULL,
	`start_sent_at` text,
	`started_at` text,
	`turn_active` integer DEFAULT false NOT NULL,
	`turn_started_at` text,
	`turn_ended_at` text,
	`turn_count` integer DEFAULT 0 NOT NULL,
	`turn_reply` text,
	`interrupt_pending` integer DEFAULT false NOT NULL,
	`interrupt_turn` integer,
	`interrupt_after` integer,
	`stop_requested` integer DEFAULT false NOT NULL,
	`stop_after` integer,
	`pending_declines` text DEFAULT '[]' NOT NULL,
	`background_tasks` integer DEFAULT 0 NOT NULL,
	`busy_seq` integer DEFAULT 0 NOT NULL,
	`busy_since` text,
	`quiet_since` text,
	`settle_due_at` text,
	`settle_cause` text,
	`last_end` text,
	`last_output_at` text,
	`activity` text,
	`activity_since` text,
	`context_usage` text,
	`rate_limit` text,
	`git_base` text,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `as_items_session` ON `as_items` (`session_id`,`id`);--> statement-breakpoint
CREATE INDEX `as_items_turn` ON `as_items` (`session_id`,`turn`);--> statement-breakpoint
CREATE INDEX `as_items_tool_use` ON `as_items` (`session_id`,`tool_use_id`);--> statement-breakpoint
CREATE INDEX `as_items_request` ON `as_items` (`session_id`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `as_items_input_uuid` ON `as_items` (`session_id`,`input_uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `as_items_ord` ON `as_items` (`session_id`,`ord`);--> statement-breakpoint
CREATE UNIQUE INDEX `as_outbox_dedupe` ON `as_outbox` (`session_id`,`kind`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `as_outbox_open` ON `as_outbox` (`state`,`session_id`,`id`);--> statement-breakpoint
CREATE INDEX `as_sessions_owner` ON `as_sessions` (`owner`);--> statement-breakpoint
CREATE INDEX `as_sessions_device` ON `as_sessions` (`device_id`,`status`);