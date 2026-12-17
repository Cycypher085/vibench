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
	`in_history_at` text,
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
	`provider` text,
	`auth_source` text,
	`claude_credential_user_id` text,
	`claude_credential_version` text,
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
	`interrupt_seq` integer DEFAULT 0 NOT NULL,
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
	`auto_input` text,
	`recovering` text,
	`start_kind` text DEFAULT 'first' NOT NULL,
	`recover` text,
	`resumed_at` text,
	`recovery_failed` text,
	`usage` text,
	`offline` text,
	`wait_seq` integer DEFAULT 0 NOT NULL,
	`release` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_applied` (
	`session_id` text NOT NULL,
	`key` text NOT NULL,
	`result` text NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT `as_applied_pk` PRIMARY KEY(`session_id`, `key`)
);
--> statement-breakpoint
CREATE TABLE `as_changes` (
	`session_id` text NOT NULL,
	`item_id` integer NOT NULL,
	`rev` integer NOT NULL,
	CONSTRAINT `as_changes_pk` PRIMARY KEY(`session_id`, `item_id`)
);
--> statement-breakpoint
CREATE TABLE `as_meta` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_outbox_uid` (
	`outbox_id` integer PRIMARY KEY,
	`uid` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`rev` integer NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_runs` (
	`session_id` text PRIMARY KEY,
	`pid` integer,
	`halted` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_secrets` (
	`session_id` text PRIMARY KEY,
	`credential` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_sync` (
	`session_id` text PRIMARY KEY,
	`change_seq` integer DEFAULT 0 NOT NULL,
	`acked_seq` integer DEFAULT 0 NOT NULL,
	`boot_seq` integer,
	`detached` integer DEFAULT false NOT NULL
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
CREATE INDEX `as_sessions_device` ON `as_sessions` (`device_id`,`status`);--> statement-breakpoint
CREATE INDEX `as_sessions_recovering` ON `as_sessions` (`device_id`,`recovering`);--> statement-breakpoint
CREATE INDEX `as_changes_rev` ON `as_changes` (`session_id`,`rev`);--> statement-breakpoint
CREATE INDEX `as_reports_session` ON `as_reports` (`session_id`,`rev`);--> statement-breakpoint
-- The triggers that keep as_sync, as_changes and as_outbox_uid (src/device/schema.ts DEVICE_TRIGGERS; drizzle-kit does not know triggers).
CREATE TRIGGER as_sessions_sync AFTER INSERT ON as_sessions BEGIN
  INSERT INTO as_sync (session_id) SELECT NEW.id WHERE NOT EXISTS (SELECT 1 FROM as_sync WHERE session_id = NEW.id);
  UPDATE as_sync SET change_seq = change_seq + 1 WHERE session_id = NEW.id;
  DELETE FROM as_changes WHERE session_id = NEW.id AND item_id = 0;
  INSERT INTO as_changes (session_id, item_id, rev) SELECT NEW.id, 0, change_seq FROM as_sync WHERE session_id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER as_sessions_change AFTER UPDATE ON as_sessions BEGIN
  UPDATE as_sync SET change_seq = change_seq + 1 WHERE session_id = NEW.id;
  DELETE FROM as_changes WHERE session_id = NEW.id AND item_id = 0;
  INSERT INTO as_changes (session_id, item_id, rev) SELECT NEW.id, 0, change_seq FROM as_sync WHERE session_id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER as_items_insert_change AFTER INSERT ON as_items BEGIN
  UPDATE as_sync SET change_seq = change_seq + 1 WHERE session_id = NEW.session_id;
  DELETE FROM as_changes WHERE session_id = NEW.session_id AND item_id = NEW.id;
  INSERT INTO as_changes (session_id, item_id, rev) SELECT NEW.session_id, NEW.id, change_seq FROM as_sync WHERE session_id = NEW.session_id;
END;
--> statement-breakpoint
CREATE TRIGGER as_items_update_change AFTER UPDATE ON as_items BEGIN
  UPDATE as_sync SET change_seq = change_seq + 1 WHERE session_id = NEW.session_id;
  DELETE FROM as_changes WHERE session_id = NEW.session_id AND item_id = NEW.id;
  INSERT INTO as_changes (session_id, item_id, rev) SELECT NEW.session_id, NEW.id, change_seq FROM as_sync WHERE session_id = NEW.session_id;
END;
--> statement-breakpoint
CREATE TRIGGER as_outbox_uid_insert AFTER INSERT ON as_outbox BEGIN
  INSERT INTO as_outbox_uid (outbox_id, uid) VALUES (NEW.id, lower(hex(randomblob(16))));
END;
