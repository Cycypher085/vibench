ALTER TABLE `issue_items` ADD `lastVersion` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Each item goes on from the highest number it has now (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md).
-- A number already used again after its version was deleted (deleting a session took artifact versions with it)
-- cannot be told from here: those stay as they are.
UPDATE `issue_items` SET `lastVersion` = COALESCE((SELECT max(`v`.`version`) FROM `issue_item_versions` `v` WHERE `v`.`issueItemId` = `issue_items`.`id`), 0);
