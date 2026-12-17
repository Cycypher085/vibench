CREATE TABLE `artifact_upload_files` (
	`uploadId` text NOT NULL,
	`versionId` text PRIMARY KEY,
	`position` integer NOT NULL,
	CONSTRAINT `fk_artifact_upload_files_uploadId_artifact_uploads_id_fk` FOREIGN KEY (`uploadId`) REFERENCES `artifact_uploads`(`id`),
	CONSTRAINT `fk_artifact_upload_files_versionId_issue_item_versions_id_fk` FOREIGN KEY (`versionId`) REFERENCES `issue_item_versions`(`id`)
);
--> statement-breakpoint
CREATE TABLE `artifact_uploads` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`title` text NOT NULL,
	`turnKey` integer NOT NULL,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_artifact_uploads_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_artifact_uploads_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
CREATE INDEX `artifact_uploads_issue` ON `artifact_uploads` (`issueId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `artifact_uploads_session` ON `artifact_uploads` (`sessionId`,`turnKey`);