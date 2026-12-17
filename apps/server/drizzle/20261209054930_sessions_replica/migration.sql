CREATE TABLE `as_commands` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`device_id` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`payload` text NOT NULL,
	`state` text NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	`sent_at` text,
	`confirmed` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_device_stores` (
	`device_id` text PRIMARY KEY,
	`store_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `as_replica_items` (
	`id` integer NOT NULL,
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
	`updated_at` text NOT NULL,
	CONSTRAINT `as_replica_items_pk` PRIMARY KEY(`session_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `as_replica_outbox` (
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
CREATE TABLE `as_replica_sessions` (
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
CREATE TABLE `as_replica_sync` (
	`session_id` text PRIMARY KEY,
	`device_id` text NOT NULL,
	`provider` text,
	`credential_user_id` text,
	`lost` integer DEFAULT false NOT NULL,
	`dead` integer DEFAULT false NOT NULL,
	`origin` text NOT NULL,
	`replica_seq` integer DEFAULT 0 NOT NULL,
	`partial_seq` integer,
	`event_id` integer DEFAULT 0 NOT NULL,
	`offline` text,
	`wait_seq` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `as_commands_key` ON `as_commands` (`session_id`,`key`);
--> statement-breakpoint
CREATE INDEX `as_commands_open` ON `as_commands` (`state`,`session_id`,`id`);
--> statement-breakpoint
CREATE INDEX `as_replica_items_turn` ON `as_replica_items` (`session_id`,`turn`);
--> statement-breakpoint
CREATE UNIQUE INDEX `as_replica_items_input_uuid` ON `as_replica_items` (`session_id`,`input_uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `as_replica_items_ord` ON `as_replica_items` (`session_id`,`ord`);
--> statement-breakpoint
CREATE UNIQUE INDEX `as_replica_outbox_dedupe` ON `as_replica_outbox` (`session_id`,`kind`,`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `as_replica_outbox_open` ON `as_replica_outbox` (`state`,`session_id`,`id`);
--> statement-breakpoint
CREATE INDEX `as_replica_sessions_owner` ON `as_replica_sessions` (`owner`);
--> statement-breakpoint
CREATE INDEX `as_replica_sessions_device` ON `as_replica_sessions` (`device_id`,`status`);
--> statement-breakpoint
CREATE INDEX `as_replica_sync_device` ON `as_replica_sync` (`device_id`);
--> statement-breakpoint
-- The sessions of before phase 5 become the replica as they were, on no device (spec question 10): their
-- items keep their numbers, which the Threads' links and the web's pages use.
INSERT INTO `as_replica_sessions` (`id`, `owner`, `device_id`, `cwd`, `agent`, `provider`, `auth_source`, `claude_credential_user_id`,
  `claude_credential_version`, `model`, `effort`, `launch`, `observe_git`, `agent_session_id`, `transcript_path`,
  `status`, `end_reason`, `error`, `ended_at`, `dead`, `run_seq`, `start_sent_at`, `started_at`, `turn_active`,
  `turn_started_at`, `turn_ended_at`, `turn_count`, `turn_reply`, `interrupt_pending`, `interrupt_turn`,
  `interrupt_after`, `interrupt_seq`, `stop_requested`, `stop_after`, `pending_declines`, `background_tasks`,
  `busy_seq`, `busy_since`, `quiet_since`, `settle_due_at`, `settle_cause`, `last_end`, `last_output_at`, `activity`,
  `activity_since`, `context_usage`, `rate_limit`, `git_base`, `last_seq`, `auto_input`, `recovering`, `start_kind`,
  `recover`, `resumed_at`, `recovery_failed`, `usage`, `offline`, `wait_seq`, `release`, `created_at`, `updated_at`)
SELECT `id`, `owner`, `device_id`, `cwd`, `agent`, `provider`, `auth_source`, `claude_credential_user_id`,
  `claude_credential_version`, `model`, `effort`, `launch`, `observe_git`, `agent_session_id`, `transcript_path`,
  `status`, `end_reason`, `error`, `ended_at`, `dead`, `run_seq`, `start_sent_at`, `started_at`, `turn_active`,
  `turn_started_at`, `turn_ended_at`, `turn_count`, `turn_reply`, `interrupt_pending`, `interrupt_turn`,
  `interrupt_after`, `interrupt_seq`, `stop_requested`, `stop_after`, `pending_declines`, `background_tasks`,
  `busy_seq`, `busy_since`, `quiet_since`, `settle_due_at`, `settle_cause`, `last_end`, `last_output_at`, `activity`,
  `activity_since`, `context_usage`, `rate_limit`, `git_base`, `last_seq`, `auto_input`, `recovering`, `start_kind`,
  `recover`, `resumed_at`, `recovery_failed`, `usage`, `offline`, `wait_seq`, `release`, `created_at`, `updated_at`
FROM `as_sessions`;
--> statement-breakpoint
INSERT INTO `as_replica_items` (`id`, `session_id`, `seq`, `ord`, `kind`, `tool_use_id`, `request_id`, `data`, `detail`, `delivery`,
  `input_uuid`, `sent_at`, `in_history_at`, `turn`, `turn_inferred`, `turn_unknown`, `origin`, `created_at`,
  `updated_at`)
SELECT `id`, `session_id`, `seq`, `ord`, `kind`, `tool_use_id`, `request_id`, `data`, `detail`, `delivery`,
  `input_uuid`, `sent_at`, `in_history_at`, `turn`, `turn_inferred`, `turn_unknown`, `origin`, `created_at`,
  `updated_at`
FROM `as_items`;
--> statement-breakpoint
-- What the server keeps of them (D28) comes from their own rows; dead as the replica's below (all of them).
INSERT INTO `as_replica_sync` (`session_id`, `device_id`, `provider`, `credential_user_id`, `lost`, `dead`, `origin`)
SELECT `id`, `device_id`, `provider`, `claude_credential_user_id`, 0, 1, 'legacy'
FROM `as_sessions`;
--> statement-breakpoint
-- One that had not ended ends now, lost: its process went with the old dispatcher and it comes back on no
-- device. Its work and waits are cleared as an end clears them (busy.ts ENDED_WORK).
UPDATE `as_replica_sessions`
SET `status` = 'ended', `end_reason` = 'lost', `ended_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    `turn_active` = 0, `background_tasks` = 0, `busy_since` = NULL, `settle_due_at` = NULL, `settle_cause` = NULL,
    `interrupt_pending` = 0, `interrupt_turn` = NULL, `interrupt_after` = NULL, `pending_declines` = '[]',
    `activity` = NULL, `activity_since` = NULL, `turn_reply` = NULL
WHERE `status` <> 'ended';
--> statement-breakpoint
-- None of them is used again: send refuses them, and nothing brings one back or waits for one.
UPDATE `as_replica_sessions`
SET `dead` = 1, `recovering` = NULL, `usage` = NULL, `offline` = NULL, `release` = NULL;
--> statement-breakpoint
-- The Threads name the old events event:<id>: the new events' numbers go on after the old ones'.
INSERT INTO `sqlite_sequence` (`name`, `seq`)
SELECT 'as_replica_outbox', max(`id`) FROM `as_outbox` HAVING max(`id`) IS NOT NULL;
--> statement-breakpoint
-- Every row came over: otherwise the CHECK fails and the whole migration is rolled back (src/db/client.ts).
CREATE TABLE `__sessions_replica_check` (`ok` integer CHECK (`ok` = 1));
--> statement-breakpoint
INSERT INTO `__sessions_replica_check`
SELECT (SELECT count(*) FROM `as_replica_sessions`) = (SELECT count(*) FROM `as_sessions`)
   AND (SELECT count(*) FROM `as_replica_sync`) = (SELECT count(*) FROM `as_sessions`)
   AND (SELECT count(*) FROM `as_replica_items`) = (SELECT count(*) FROM `as_items`)
   AND (SELECT count(*) FROM `as_replica_sessions` WHERE `status` <> 'ended' OR `dead` = 0) = 0
   AND coalesce((SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'as_replica_outbox'), 0)
       >= coalesce((SELECT max(`id`) FROM `as_outbox`), 0);
--> statement-breakpoint
DROP TABLE `__sessions_replica_check`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_session`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_turn`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_tool_use`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_request`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_input_uuid`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_items_ord`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_outbox_dedupe`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_outbox_open`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_sessions_owner`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_sessions_device`;
--> statement-breakpoint
DROP INDEX IF EXISTS `as_sessions_recovering`;
--> statement-breakpoint
-- vibench:removes-rows as_sessions, as_items, as_events, as_outbox
-- The old tables go (spec question 10): the backup before the migration keeps them, the raw events with them.
DROP TABLE `as_events`;
--> statement-breakpoint
DROP TABLE `as_items`;
--> statement-breakpoint
DROP TABLE `as_outbox`;
--> statement-breakpoint
DROP TABLE `as_sessions`;
