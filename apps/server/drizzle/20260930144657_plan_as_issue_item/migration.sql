CREATE TABLE `issue_item_versions` (
	`id` text PRIMARY KEY,
	`issueItemId` text NOT NULL,
	`version` integer NOT NULL,
	`content` text NOT NULL,
	`filePath` text,
	`sessionId` text,
	`requestId` text,
	`annotations` text NOT NULL,
	`comment` text,
	`decision` text,
	`decidedAt` text,
	`executionSessionId` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_item_versions_issueItemId_issue_items_id_fk` FOREIGN KEY (`issueItemId`) REFERENCES `issue_items`(`id`),
	CONSTRAINT `fk_issue_item_versions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_issue_item_versions_executionSessionId_sessions_id_fk` FOREIGN KEY (`executionSessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
CREATE TABLE `issue_items` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`type` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_items_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
--> statement-breakpoint
ALTER TABLE `session_items` ADD `issueItemVersionId` text REFERENCES issue_item_versions(id);--> statement-breakpoint
CREATE UNIQUE INDEX `issue_item_versions_number` ON `issue_item_versions` (`issueItemId`,`version`);--> statement-breakpoint
CREATE INDEX `issue_item_versions_request` ON `issue_item_versions` (`sessionId`,`requestId`);--> statement-breakpoint
CREATE INDEX `issue_items_issue` ON `issue_items` (`issueId`,`createdAt`);--> statement-breakpoint
-- Written by hand from here on: the plans that are kept on the timeline move into the new tables.
-- A plan is a request of ExitPlanMode whose input.plan is a string. Every issue that has one gets a
-- plan item, every such request becomes a version of it, numbered in the order of the requests
-- across all sessions of the issue. Questions and requests without a readable plan are not touched.
INSERT INTO `issue_items` (`id`, `issueId`, `type`, `createdAt`, `updatedAt`)
SELECT 'ii_' || upper(hex(randomblob(13))), s.`issueId`, 'plan', min(i.`createdAt`), max(i.`updatedAt`)
FROM `session_items` i
JOIN `sessions` s ON s.`id` = i.`sessionId`
WHERE i.`kind` = 'request'
	AND json_extract(i.`data`, '$.toolName') = 'ExitPlanMode'
	AND json_type(i.`data`, '$.input.plan') = 'text'
GROUP BY s.`issueId`;
--> statement-breakpoint
-- What was sent to claude (answer of kind revise) wins over a draft (review); an executed version
-- had its draft deleted at the time. decidedAt is when the request last changed: an answered
-- request does not change again.
INSERT INTO `issue_item_versions` (
	`id`, `issueItemId`, `version`, `content`, `filePath`, `sessionId`, `requestId`,
	`annotations`, `comment`, `decision`, `decidedAt`, `executionSessionId`, `createdAt`, `updatedAt`
)
SELECT
	'iiv_' || upper(hex(randomblob(13))),
	ii.`id`,
	row_number() OVER (PARTITION BY s.`issueId` ORDER BY i.`id`),
	json_extract(i.`data`, '$.input.plan'),
	CASE WHEN json_type(i.`data`, '$.input.planFilePath') = 'text' THEN json_extract(i.`data`, '$.input.planFilePath') END,
	i.`sessionId`,
	i.`requestId`,
	CASE
		WHEN json_extract(i.`data`, '$.answer.kind') = 'revise' AND json_type(i.`data`, '$.answer.annotations') = 'array'
			THEN json_extract(i.`data`, '$.answer.annotations')
		WHEN json_extract(i.`data`, '$.answer.kind') IS NOT 'revise' AND json_type(i.`data`, '$.review.annotations') = 'array'
			THEN json_extract(i.`data`, '$.review.annotations')
		ELSE '[]'
	END,
	CASE
		WHEN json_extract(i.`data`, '$.answer.kind') = 'revise' THEN
			CASE WHEN json_type(i.`data`, '$.answer.comment') = 'text' THEN json_extract(i.`data`, '$.answer.comment') END
		WHEN json_type(i.`data`, '$.review.comment') = 'text' THEN json_extract(i.`data`, '$.review.comment')
	END,
	CASE WHEN json_extract(i.`data`, '$.answer.kind') IN ('revise', 'execute') THEN json_extract(i.`data`, '$.answer.kind') END,
	CASE WHEN json_extract(i.`data`, '$.answer.kind') IN ('revise', 'execute') THEN i.`updatedAt` END,
	CASE WHEN json_extract(i.`data`, '$.answer.kind') = 'execute'
		THEN (SELECT e.`id` FROM `sessions` e WHERE e.`id` = json_extract(i.`data`, '$.answer.sessionId'))
	END,
	i.`createdAt`,
	i.`updatedAt`
FROM `session_items` i
JOIN `sessions` s ON s.`id` = i.`sessionId`
JOIN `issue_items` ii ON ii.`issueId` = s.`issueId` AND ii.`type` = 'plan'
WHERE i.`kind` = 'request'
	AND json_extract(i.`data`, '$.toolName') = 'ExitPlanMode'
	AND json_type(i.`data`, '$.input.plan') = 'text';
--> statement-breakpoint
-- The request on the timeline keeps claude's input and its own state, and points to its version.
UPDATE `session_items`
SET
	`issueItemVersionId` = (
		SELECT v.`id` FROM `issue_item_versions` v
		WHERE v.`sessionId` = `session_items`.`sessionId` AND v.`requestId` = `session_items`.`requestId`
	),
	`data` = json_remove(`data`, '$.review', '$.answer')
WHERE `kind` = 'request'
	AND json_extract(`data`, '$.toolName') = 'ExitPlanMode'
	AND json_type(`data`, '$.input.plan') = 'text';
