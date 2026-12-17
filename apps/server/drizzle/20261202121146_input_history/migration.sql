ALTER TABLE `as_items` ADD `in_history_at` text;
--> statement-breakpoint
UPDATE as_sessions SET last_end = json_insert(last_end, '$.inHistory', json('[]')) WHERE last_end IS NOT NULL;
--> statement-breakpoint
UPDATE as_outbox SET payload = json_insert(payload, '$.lastEnd.inHistory', json('[]')) WHERE kind = 'ended';
