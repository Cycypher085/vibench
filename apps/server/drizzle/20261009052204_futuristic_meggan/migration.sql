ALTER TABLE `issues` ADD `agent` text DEFAULT 'claude' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `model` text DEFAULT 'claude-opus-5-5' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `effort` text;