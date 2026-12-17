CREATE TABLE `__new_acceptance_submissions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`round` integer NOT NULL,
	`kind` text DEFAULT 'acceptance' NOT NULL,
	`verdict` text,
	`reportVersionId` text NOT NULL,
	`createdAt` text NOT NULL,
	`settledAt` text,
	`turnKey` integer DEFAULT 0 NOT NULL,
	`invalidatedAt` text,
	CONSTRAINT `fk_acceptance_submissions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_acceptance_submissions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_acceptance_submissions_reportVersionId_issue_item_versions_id_fk` FOREIGN KEY (`reportVersionId`) REFERENCES `issue_item_versions`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_acceptance_submissions`(`id`, `issueId`, `sessionId`, `round`, `verdict`, `reportVersionId`, `createdAt`, `settledAt`, `turnKey`, `invalidatedAt`) SELECT `id`, `issueId`, `sessionId`, `round`, `verdict`, `reportVersionId`, `createdAt`, `settledAt`, `turnKey`, `invalidatedAt` FROM `acceptance_submissions`;--> statement-breakpoint
DROP TABLE `acceptance_submissions`;--> statement-breakpoint
ALTER TABLE `__new_acceptance_submissions` RENAME TO `acceptance_submissions`;--> statement-breakpoint
CREATE UNIQUE INDEX `acceptance_submissions_round` ON `acceptance_submissions` (`issueId`,`kind`,`round`);--> statement-breakpoint
CREATE INDEX `acceptance_submissions_session` ON `acceptance_submissions` (`sessionId`);