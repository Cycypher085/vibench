CREATE TABLE `crd_task_notes` (
	`coordinator_id` text NOT NULL,
	`task` integer NOT NULL,
	`n` integer NOT NULL,
	`author` text,
	`text` text NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT `crd_task_notes_pk` PRIMARY KEY(`coordinator_id`, `task`, `n`)
);
--> statement-breakpoint
INSERT INTO crd_task_notes (coordinator_id, task, n, author, text, at)
SELECT coordinator_id, n, 1, NULL, note, updated_at FROM crd_tasks WHERE note IS NOT NULL;
--> statement-breakpoint
CREATE TEMP TABLE check_task_notes (missing INTEGER CHECK (missing = 0));
--> statement-breakpoint
INSERT INTO check_task_notes SELECT count(*) FROM crd_tasks AS t
WHERE t.note IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM crd_task_notes AS p WHERE p.coordinator_id = t.coordinator_id AND p.task = t.n
  AND p.n = 1 AND p.author IS NULL AND CAST(p.text AS BLOB) = CAST(t.note AS BLOB) AND p.at = t.updated_at
);
--> statement-breakpoint
DROP TABLE check_task_notes;
--> statement-breakpoint
ALTER TABLE `crd_tasks` DROP COLUMN `note`;