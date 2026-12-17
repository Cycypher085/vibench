CREATE TABLE `coordinator_issues` (
	`coordinatorId` text NOT NULL,
	`issueId` text NOT NULL,
	`createdAt` text NOT NULL,
	`position` integer NOT NULL,
	`firstSeq` integer NOT NULL,
	`prefixEnd` integer NOT NULL,
	`userTextStart` integer NOT NULL,
	CONSTRAINT `coordinator_issues_pk` PRIMARY KEY(`coordinatorId`, `issueId`),
	CONSTRAINT `fk_coordinator_issues_coordinatorId_crd_coordinators_id_fk` FOREIGN KEY (`coordinatorId`) REFERENCES `crd_coordinators`(`id`),
	CONSTRAINT `fk_coordinator_issues_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
CREATE INDEX `coordinator_issues_issue` ON `coordinator_issues` (`issueId`,`coordinatorId`);