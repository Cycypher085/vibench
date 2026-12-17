ALTER TABLE `issue_item_versions` ADD `endedAs` text;--> statement-breakpoint
-- The state of a plan's version was its request's. Kept on the version from now on: a version without a
-- decision is cancelled when its request was, still waits when its request does, and closed otherwise
-- (answered without a decision on record, or no request found).
UPDATE `issue_item_versions` SET `endedAs` = CASE (
  SELECT json_extract(`session_items`.`data`, '$.state') FROM `session_items`
  WHERE `session_items`.`sessionId` = `issue_item_versions`.`sessionId`
    AND `session_items`.`requestId` = `issue_item_versions`.`requestId`
    AND `session_items`.`issueItemVersionId` = `issue_item_versions`.`id`
) WHEN 'cancelled' THEN 'cancelled' WHEN 'pending' THEN NULL ELSE 'closed' END
WHERE `decision` IS NULL AND `issueItemId` IN (SELECT `id` FROM `issue_items` WHERE `type` = 'plan');
