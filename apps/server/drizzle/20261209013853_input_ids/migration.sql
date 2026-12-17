-- An input is known by its id, not by its item's number (kb/plans/2026-12-07-runtime-layering/
-- sessions-on-device.md D10, the first of the phase's two migrations). The Coordinator's two columns that
-- point at an input, the session rows' end snapshots and recovery failures, and the events not taken yet
-- name an input by its id (as_items.input_uuid) from now on. The numbers the sessions package keeps for
-- itself (recover.own, usage.input) and the events already taken stay as they are.
--
-- drizzle-kit wrote the four ALTERs; it missed that crd_entries_input covers input_item (SQLite cannot drop
-- an indexed column), so the index is dropped before and made again on input_id after.
ALTER TABLE `crd_batch_attempts` ADD `input_id` text;--> statement-breakpoint
ALTER TABLE `crd_entries` ADD `input_id` text;--> statement-breakpoint
-- 1. The Coordinator's columns. as_items.id is the table's own key: the number names one row of one session.
UPDATE `crd_entries` SET `input_id` = (
  SELECT i.`input_uuid` FROM `as_items` i WHERE i.`id` = `crd_entries`.`input_item` AND i.`session_id` = `crd_entries`.`input_session`
) WHERE `input_item` IS NOT NULL;--> statement-breakpoint
UPDATE `crd_batch_attempts` SET `input_id` = (
  SELECT i.`input_uuid` FROM `as_items` i WHERE i.`id` = `crd_batch_attempts`.`input_item`
) WHERE `input_item` IS NOT NULL;--> statement-breakpoint
-- 2. The session rows: the end snapshot's four lists and the last recovery failure's inputs. A list a row
-- does not have stays absent; the order of each list is kept.
UPDATE `as_sessions` SET `last_end` = json_set(`last_end`, '$.failed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_sessions`.`last_end`, '$.failed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE json_type(`last_end`, '$.failed') = 'array';--> statement-breakpoint
UPDATE `as_sessions` SET `last_end` = json_set(`last_end`, '$.queued', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_sessions`.`last_end`, '$.queued') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE json_type(`last_end`, '$.queued') = 'array';--> statement-breakpoint
UPDATE `as_sessions` SET `last_end` = json_set(`last_end`, '$.handed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_sessions`.`last_end`, '$.handed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE json_type(`last_end`, '$.handed') = 'array';--> statement-breakpoint
UPDATE `as_sessions` SET `last_end` = json_set(`last_end`, '$.inHistory', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_sessions`.`last_end`, '$.inHistory') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE json_type(`last_end`, '$.inHistory') = 'array';--> statement-breakpoint
UPDATE `as_sessions` SET `recovery_failed` = json_set(`recovery_failed`, '$.inputs', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_sessions`.`recovery_failed`, '$.inputs') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE json_type(`recovery_failed`, '$.inputs') = 'array';--> statement-breakpoint
-- 3. The events not taken yet (waiting, ready), by kind: turn_ended's three lists, start_failed's failed,
-- ended's end snapshot, the input of input_failed and input_unknown, the inputs of waiting and
-- recovery_failed. Those taken already were handled with the numbers and stay as they were.
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.inputs', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.inputs') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` IN ('turn_ended', 'waiting', 'recovery_failed') AND json_type(`payload`, '$.inputs') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.inferred', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.inferred') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'turn_ended' AND json_type(`payload`, '$.inferred') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.unattributed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.unattributed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'turn_ended' AND json_type(`payload`, '$.unattributed') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.failed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.failed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'start_failed' AND json_type(`payload`, '$.failed') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.lastEnd.failed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.lastEnd.failed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'ended' AND json_type(`payload`, '$.lastEnd.failed') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.lastEnd.queued', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.lastEnd.queued') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'ended' AND json_type(`payload`, '$.lastEnd.queued') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.lastEnd.handed', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.lastEnd.handed') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'ended' AND json_type(`payload`, '$.lastEnd.handed') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.lastEnd.inHistory', json((
  SELECT json_group_array(u) FROM (
    SELECT i.`input_uuid` AS u FROM json_each(`as_outbox`.`payload`, '$.lastEnd.inHistory') e LEFT JOIN `as_items` i ON i.`id` = e.value ORDER BY e.key
  )
))) WHERE `state` IN ('waiting', 'ready') AND `kind` = 'ended' AND json_type(`payload`, '$.lastEnd.inHistory') = 'array';--> statement-breakpoint
UPDATE `as_outbox` SET `payload` = json_set(`payload`, '$.input', (
  SELECT i.`input_uuid` FROM `as_items` i WHERE i.`id` = json_extract(`as_outbox`.`payload`, '$.input')
)) WHERE `state` IN ('waiting', 'ready') AND `kind` IN ('input_failed', 'input_unknown') AND json_type(`payload`, '$.input') = 'integer';--> statement-breakpoint
-- 4. Not one input may be left without its id: a column that named an input names one now, and every list
-- and input changed above holds ids only. Otherwise the CHECK fails and the whole migration is rolled back
-- (src/db/client.ts).
CREATE TABLE `__input_ids_check` (`ok` integer CHECK (`ok` = 1));--> statement-breakpoint
INSERT INTO `__input_ids_check`
SELECT (SELECT count(*) FROM `crd_entries` WHERE `input_item` IS NOT NULL) = (SELECT count(*) FROM `crd_entries` WHERE `input_id` IS NOT NULL)
   AND (SELECT count(*) FROM `crd_batch_attempts` WHERE `input_item` IS NOT NULL) = (SELECT count(*) FROM `crd_batch_attempts` WHERE `input_id` IS NOT NULL)
   AND NOT EXISTS (
     SELECT 1 FROM `as_sessions` s, json_each(s.`last_end`) l, json_each(l.value) e
     WHERE l.key IN ('failed', 'queued', 'handed', 'inHistory') AND l.type = 'array' AND e.type <> 'text'
   )
   AND NOT EXISTS (SELECT 1 FROM `as_sessions` s, json_each(s.`recovery_failed`, '$.inputs') e WHERE e.type <> 'text')
   AND NOT EXISTS (
     SELECT 1 FROM `as_outbox` o, json_each(o.`payload`) l, json_each(l.value) e
     WHERE o.`state` IN ('waiting', 'ready') AND l.type = 'array' AND e.type <> 'text'
       AND ((o.`kind` = 'turn_ended' AND l.key IN ('inputs', 'inferred', 'unattributed'))
         OR (o.`kind` = 'start_failed' AND l.key = 'failed')
         OR (o.`kind` IN ('waiting', 'recovery_failed') AND l.key = 'inputs'))
   )
   AND NOT EXISTS (
     SELECT 1 FROM `as_outbox` o, json_each(o.`payload`, '$.lastEnd') l, json_each(l.value) e
     WHERE o.`state` IN ('waiting', 'ready') AND o.`kind` = 'ended' AND l.key IN ('failed', 'queued', 'handed', 'inHistory')
       AND l.type = 'array' AND e.type <> 'text'
   )
   AND NOT EXISTS (
     SELECT 1 FROM `as_outbox` WHERE `state` IN ('waiting', 'ready') AND `kind` IN ('input_failed', 'input_unknown')
       AND json_type(`payload`, '$.input') <> 'text'
   );--> statement-breakpoint
DROP TABLE `__input_ids_check`;--> statement-breakpoint
DROP INDEX `crd_entries_input`;--> statement-breakpoint
ALTER TABLE `crd_batch_attempts` DROP COLUMN `input_item`;--> statement-breakpoint
ALTER TABLE `crd_entries` DROP COLUMN `input_item`;--> statement-breakpoint
CREATE INDEX `crd_entries_input` ON `crd_entries` (`input_session`,`input_id`);
