CREATE TABLE `coordinator_notice_deliveries` (
	`coordinatorId` text NOT NULL,
	`noticeId` integer NOT NULL,
	`subscriptionId` text NOT NULL,
	`revision` integer NOT NULL,
	`state` text NOT NULL,
	`attempts` integer NOT NULL,
	`nextAttemptAt` text NOT NULL,
	`claimedUntil` text,
	`lastStatus` integer,
	`settledAt` text,
	CONSTRAINT `coordinator_notice_deliveries_pk` PRIMARY KEY(`coordinatorId`, `noticeId`, `subscriptionId`)
);
--> statement-breakpoint
ALTER TABLE `crd_notices` ADD `settled_at` text;--> statement-breakpoint
ALTER TABLE `crd_notices` ADD `settled_as` text;--> statement-breakpoint
CREATE INDEX `coordinator_notice_deliveries_pending` ON `coordinator_notice_deliveries` (`state`,`nextAttemptAt`);