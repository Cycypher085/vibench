CREATE TABLE `issue_attachments` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`name` text NOT NULL,
	`fileId` text NOT NULL,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_issue_attachments_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_attachments_fileId_files_id_fk` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `issue_attachments_name` ON `issue_attachments` (`issueId`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `issue_attachments_file` ON `issue_attachments` (`fileId`);
--> statement-breakpoint
-- vibench:logs issue_attachments
INSERT INTO issue_attachments (id, issueId, name, fileId, createdAt)
SELECT i.id, i.issueId, i.name, v.fileId, i.createdAt
FROM issue_items i JOIN issue_item_versions v ON v.issueItemId = i.id AND v.version = 1
WHERE i.type = 'attachment' ORDER BY i.rowid;
--> statement-breakpoint
CREATE TABLE __check_attachments (ok integer NOT NULL CHECK (ok = 1));
--> statement-breakpoint
-- Require exactly one version and a file belonging to the same Issue before removing the originals.
INSERT INTO __check_attachments
SELECT n = (SELECT count(*) FROM issue_attachments)
   AND n = (SELECT count(*) FROM issue_item_versions v JOIN issue_attachments a ON a.id = v.issueItemId)
   AND n = (
     SELECT count(*) FROM issue_attachments a
     JOIN issue_items i ON i.id = a.id AND i.type = 'attachment'
     JOIN issue_item_versions v ON v.issueItemId = i.id AND v.version = 1
     JOIN files f ON f.id = a.fileId AND f.issueId = a.issueId
     WHERE a.issueId = i.issueId AND a.name = i.name AND a.createdAt = i.createdAt AND a.fileId = v.fileId
   )
FROM (SELECT count(*) AS n FROM issue_items WHERE type = 'attachment');
--> statement-breakpoint
-- vibench:removes-rows issue_item_versions
DELETE FROM issue_item_versions WHERE issueItemId IN (SELECT id FROM issue_attachments);
--> statement-breakpoint
-- vibench:removes-rows issue_items
DELETE FROM issue_items WHERE type = 'attachment';
--> statement-breakpoint
INSERT INTO __check_attachments
SELECT NOT EXISTS (SELECT 1 FROM issue_items WHERE type = 'attachment')
   AND NOT EXISTS (
     SELECT 1 FROM issue_item_versions v LEFT JOIN issue_items i ON i.id = v.issueItemId WHERE i.id IS NULL
   );
--> statement-breakpoint
DROP TABLE __check_attachments;
