CREATE TABLE `__new_issue_item_files` (
 `versionId` text PRIMARY KEY NOT NULL REFERENCES `issue_item_versions`(`id`),
 `mime` text NOT NULL, `size` integer NOT NULL, `sha256` text NOT NULL,
 `bytes` blob, `deviceId` text, `modifiedAt` text
);
--> statement-breakpoint
INSERT INTO `__new_issue_item_files` (`versionId`, `mime`, `size`, `sha256`, `bytes`, `deviceId`, `modifiedAt`)
 SELECT f.`versionId`, f.`mime`, f.`size`, f.`sha256`, f.`bytes`, s.`deviceId`, NULL
 FROM `issue_item_files` f LEFT JOIN `issue_item_versions` v ON v.id=f.versionId LEFT JOIN sessions s ON s.id=v.sessionId;
--> statement-breakpoint
DROP TABLE `issue_item_files`;
--> statement-breakpoint
ALTER TABLE `__new_issue_item_files` RENAME TO `issue_item_files`;
--> statement-breakpoint
CREATE TABLE `__new_acceptance_submissions` (
 `id` text PRIMARY KEY NOT NULL, `issueId` text NOT NULL REFERENCES `issues`(`id`),
 `sessionId` text NOT NULL REFERENCES `sessions`(`id`), `round` integer NOT NULL,
 `verdict` text NOT NULL, `reportVersionId` text NOT NULL REFERENCES `issue_item_versions`(`id`),
 `createdAt` text NOT NULL, `settledAt` text
);
--> statement-breakpoint
INSERT INTO `__new_acceptance_submissions` (`id`, `issueId`, `sessionId`, `round`, `verdict`, `reportVersionId`, `createdAt`, `settledAt`)
 SELECT `id`, `issueId`, `sessionId`, `round`, `verdict`, `reportVersionId`, `createdAt`, `createdAt` FROM `acceptance_submissions`;
--> statement-breakpoint
DROP TABLE `acceptance_submissions`;
--> statement-breakpoint
ALTER TABLE `__new_acceptance_submissions` RENAME TO `acceptance_submissions`;
--> statement-breakpoint
CREATE UNIQUE INDEX `acceptance_submissions_round` ON `acceptance_submissions` (`issueId`,`round`);
--> statement-breakpoint
CREATE INDEX `acceptance_submissions_session` ON `acceptance_submissions` (`sessionId`);
--> statement-breakpoint
CREATE TABLE `acceptance_files` (
 `submissionId` text NOT NULL REFERENCES `acceptance_submissions`(`id`),
 `versionId` text PRIMARY KEY NOT NULL REFERENCES `issue_item_versions`(`id`),
 `position` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `acceptance_files` (`submissionId`, `versionId`, `position`)
 SELECT a.id, v.id, row_number() OVER (PARTITION BY a.id ORDER BY v.rowid) - 1
 FROM acceptance_submissions a JOIN issue_item_versions v ON v.sessionId=a.sessionId
 JOIN issue_items i ON i.id=v.issueItemId WHERE i.type='artifact' AND v.id<>a.reportVersionId;
