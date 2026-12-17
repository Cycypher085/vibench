ALTER TABLE `crd_workers` ADD `read_only` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `independent_check` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `full_context` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE crd_workers SET read_only = 1, full_context = 1 WHERE role = 'advisor';--> statement-breakpoint
UPDATE crd_workers SET independent_check = 1 WHERE role IN ('review', 'verify');
