ALTER TABLE `issues` RENAME COLUMN `acceptanceRequest` TO `followUpRequest`;
--> statement-breakpoint
ALTER TABLE `issues` ADD `autoReview` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `issues` ADD `reviewAgent` text;
--> statement-breakpoint
ALTER TABLE `issues` ADD `reviewModel` text;
--> statement-breakpoint
ALTER TABLE `issues` ADD `reviewEffort` text;
--> statement-breakpoint
CREATE TABLE `follow_up_agent_settings` (
  `userId` text NOT NULL,
  `kind` text NOT NULL,
  `agent` text NOT NULL,
  `model` text NOT NULL,
  `effort` text,
  CONSTRAINT `follow_up_agent_settings_pk` PRIMARY KEY(`userId`, `kind`),
  CONSTRAINT `fk_follow_up_agent_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
