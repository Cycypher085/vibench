ALTER TABLE `issues` ADD `initial_kind` text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `design_skills` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `execute_agent` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `execute_model` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `execute_effort` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `purpose` text;--> statement-breakpoint
UPDATE `issues` SET `initial_kind` = 'planning' WHERE `planMode` = 1;--> statement-breakpoint
UPDATE `issues` SET `execute_agent` = `agent`, `execute_model` = `model`, `execute_effort` = `effort`;
