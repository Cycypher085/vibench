-- The file layer (kb/plans/2026-11-10-file-layer-spec.md): every row of issue_item_files becomes a
-- row of files with an id of its own, 'fil_' and the ULID of its version, and the version points at
-- it with fileId. Where the file was on its device moves from the version's filePath to the file's
-- path; filePath stays only on plan versions. Bytes, sizes and checksums are copied as they are.
CREATE TABLE `files` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`bytes` blob,
	`deviceId` text,
	`path` text,
	`modifiedAt` text,
	`width` integer,
	`height` integer,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_files_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
ALTER TABLE `issue_item_versions` ADD `fileId` text REFERENCES files(id);--> statement-breakpoint
CREATE INDEX `files_issue` ON `files` (`issueId`);--> statement-breakpoint
CREATE UNIQUE INDEX `issue_item_versions_file` ON `issue_item_versions` (`fileId`) WHERE "issue_item_versions"."fileId" IS NOT NULL;--> statement-breakpoint
INSERT INTO `files` (`id`, `issueId`, `name`, `mime`, `size`, `sha256`, `bytes`, `deviceId`, `path`, `modifiedAt`, `width`, `height`, `createdAt`)
SELECT 'fil_' || substr(v.`id`, 5), i.`issueId`, coalesce(i.`name`, ''), f.`mime`, f.`size`, f.`sha256`, f.`bytes`,
       f.`deviceId`, v.`filePath`, f.`modifiedAt`, f.`width`, f.`height`, v.`createdAt`
FROM `issue_item_files` f
JOIN `issue_item_versions` v ON v.`id` = f.`versionId`
JOIN `issue_items` i ON i.`id` = v.`issueItemId`;--> statement-breakpoint
UPDATE `issue_item_versions` SET `fileId` = 'fil_' || substr(`id`, 5), `filePath` = NULL
WHERE `id` IN (SELECT `versionId` FROM `issue_item_files`);--> statement-breakpoint
-- Not one file may be left behind: when a count differs the CHECK fails and the whole migration is
-- rolled back (src/db/client.ts).
CREATE TABLE `__file_layer_check` (`ok` integer CHECK (`ok` = 1));--> statement-breakpoint
INSERT INTO `__file_layer_check`
SELECT (SELECT count(*) FROM `files`) = (SELECT count(*) FROM `issue_item_files`)
   AND (SELECT count(*) FROM `issue_item_versions` WHERE `fileId` IS NOT NULL) = (SELECT count(*) FROM `issue_item_files`);--> statement-breakpoint
DROP TABLE `__file_layer_check`;--> statement-breakpoint
-- vibench:removes-rows issue_item_files
DROP TABLE `issue_item_files`;
