ALTER TABLE `crd_batches` ADD `auto_retries` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_coordinators` ADD `router_switch` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_router_sessions` ADD `items_cursor` integer;--> statement-breakpoint
ALTER TABLE `crd_router_sessions` ADD `last_turn` integer;--> statement-breakpoint
ALTER TABLE `crd_worker_sessions` ADD `ended_reason` text;--> statement-breakpoint
ALTER TABLE `crd_worker_sessions` ADD `death_counted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `switch_requested` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `fail_streak` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_worker_sessions` ADD `turns_seen` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_worker_sessions` ADD `failed_run` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_worker_sessions` ADD `settling_refused` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- What of a Worker session was taken before these columns: the turns whose events were consumed are seen, the
-- deaths and failed exits whose events were consumed are handled (fail_streak is new: it counts from 0). A turn
-- whose event is still to come (on the device, or not consumed) is not seen: its reply may still reach the
-- Thread. A session from before phase 5 (legacy) has no events here: all its turns were taken.
UPDATE `crd_worker_sessions` SET
  `turns_seen` = COALESCE(
    (SELECT `r`.`turn_count` FROM `as_replica_sessions` `r`
      JOIN `as_replica_sync` `s` ON `s`.`session_id` = `r`.`id`
      WHERE `r`.`id` = `crd_worker_sessions`.`session_id` AND `s`.`origin` = 'legacy'),
    (SELECT MAX(json_extract(`o`.`payload`, '$.turn')) FROM `as_replica_outbox` `o`
      WHERE `o`.`session_id` = `crd_worker_sessions`.`session_id` AND `o`.`state` = 'consumed'
        AND `o`.`kind` = 'turn_ended'),
    0
  ),
  `death_counted` = EXISTS (SELECT 1 FROM `as_replica_outbox` `o`
    WHERE `o`.`session_id` = `crd_worker_sessions`.`session_id` AND `o`.`state` = 'consumed'
      AND (`o`.`kind` = 'start_failed'
        OR (`o`.`kind` = 'recovery_failed' AND json_extract(`o`.`payload`, '$.retryable') = 0))),
  `failed_run` = COALESCE(
    (SELECT MAX(json_extract(`o`.`payload`, '$.lastEnd.runSeq')) FROM `as_replica_outbox` `o`
      WHERE `o`.`session_id` = `crd_worker_sessions`.`session_id` AND `o`.`state` = 'consumed'
        AND `o`.`kind` = 'ended' AND json_extract(`o`.`payload`, '$.reason') = 'failed'
        AND json_extract(`o`.`payload`, '$.lastEnd.stopRequested') = 0),
    0
  );
