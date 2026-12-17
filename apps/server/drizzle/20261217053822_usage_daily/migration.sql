CREATE TABLE `usage_daily` (
	`day` text NOT NULL,
	`entry` text NOT NULL,
	`source` text NOT NULL,
	`count` integer NOT NULL,
	CONSTRAINT `usage_daily_pk` PRIMARY KEY(`day`, `entry`, `source`)
);
--> statement-breakpoint
ALTER TABLE `logins` ADD `agentCheck` integer DEFAULT false NOT NULL;