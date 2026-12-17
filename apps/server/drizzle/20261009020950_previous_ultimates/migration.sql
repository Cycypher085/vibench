ALTER TABLE `sessions` RENAME COLUMN `claudeSessionId` TO `agentSessionId`;--> statement-breakpoint
ALTER TABLE `sessions` ADD `agent` text DEFAULT 'claude' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `model` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `effort` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `observedModel` text;