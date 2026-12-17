ALTER TABLE `crd_workers` ADD `long_turn_key` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `long_turn_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `long_turn_next_at` text;--> statement-breakpoint
UPDATE crd_workers SET long_turn_key = stall_key, long_turn_count = stall_count,
  long_turn_next_at = stall_next_at, stall_key = NULL, stall_count = 0, stall_next_at = NULL
WHERE stall_key LIKE 'turn:%';
