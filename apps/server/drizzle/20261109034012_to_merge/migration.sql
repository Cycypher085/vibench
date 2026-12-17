ALTER TABLE `issues` ADD `toMergeAt` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `mergeAgent` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `mergeModel` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `mergeEffort` text;--> statement-breakpoint
-- Preserve existing category ids and Issue placement; make room immediately before Done.
UPDATE categories SET position = position + 1 WHERE type = 'done';
--> statement-breakpoint
INSERT INTO categories (id, projectId, type, name, description, position, createdAt, updatedAt)
SELECT 'cat_' || upper(hex(randomblob(13))), projects.id, 'to_merge', 'To Merge',
  '验收通过，等着合回目标分支。',
  COALESCE((SELECT MIN(position) - 1 FROM categories WHERE projectId = projects.id AND type = 'done'),
    (SELECT MAX(position) + 1 FROM categories WHERE projectId = projects.id), 0),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM projects;
