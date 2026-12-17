CREATE TABLE `categories` (
	`id` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`description` text NOT NULL,
	`position` integer NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_categories_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`)
);
--> statement-breakpoint
INSERT INTO categories (id, projectId, name, type, description, position, createdAt, updatedAt) SELECT 'cat_' || upper(hex(randomblob(13))), id, 'Backlog', 'backlog', '还没决定什么时候做。', 0, createdAt, createdAt FROM projects;
--> statement-breakpoint
INSERT INTO categories (id, projectId, name, type, description, position, createdAt, updatedAt) SELECT 'cat_' || upper(hex(randomblob(13))), id, 'To Do', 'todo', '决定要做，等着启动。', 1, createdAt, createdAt FROM projects;
--> statement-breakpoint
INSERT INTO categories (id, projectId, name, type, description, position, createdAt, updatedAt) SELECT 'cat_' || upper(hex(randomblob(13))), id, 'In Progress', 'in_progress', '已经启动，Agent 在工作或在等你。', 2, createdAt, createdAt FROM projects;
--> statement-breakpoint
INSERT INTO categories (id, projectId, name, type, description, position, createdAt, updatedAt) SELECT 'cat_' || upper(hex(randomblob(13))), id, 'In Review', 'in_review', 'Agent 汇报完成，等你验收。', 3, createdAt, createdAt FROM projects;
--> statement-breakpoint
INSERT INTO categories (id, projectId, name, type, description, position, createdAt, updatedAt) SELECT 'cat_' || upper(hex(randomblob(13))), id, 'Done', 'done', '验收通过。', 4, createdAt, createdAt FROM projects;
--> statement-breakpoint
CREATE TABLE __new_issues (
  id text PRIMARY KEY,
  projectId text NOT NULL REFERENCES projects(id),
  categoryId text NOT NULL REFERENCES categories(id),
  agent text DEFAULT 'claude' NOT NULL,
  model text DEFAULT 'claude-opus-5-5' NOT NULL,
  effort text,
  title text NOT NULL,
  description text NOT NULL,
  planMode integer NOT NULL,
  workspace text NOT NULL,
  acceptanceCriteria text,
  status text NOT NULL,
  errorText text,
  createdAt text NOT NULL,
  updatedAt text NOT NULL
);
--> statement-breakpoint
INSERT INTO __new_issues (id, projectId, agent, model, effort, title, description, planMode, workspace, acceptanceCriteria, status, errorText, createdAt, updatedAt, categoryId)
SELECT i.id, i.projectId, i.agent, i.model, i.effort, i.title, i.description, i.planMode, i.workspace, i.acceptanceCriteria, i.status, i.errorText, i.createdAt, i.updatedAt,
  (SELECT c.id FROM categories c WHERE c.projectId = i.projectId AND c.type =
    CASE i.status WHEN 'draft' THEN 'backlog' WHEN 'pending_acceptance' THEN 'in_review'
      WHEN 'done' THEN 'done' WHEN 'cancelled' THEN 'done' ELSE 'in_progress' END
    ORDER BY c.position, c.id LIMIT 1)
FROM issues i;
--> statement-breakpoint
DROP TABLE issues;
--> statement-breakpoint
ALTER TABLE __new_issues RENAME TO issues;
--> statement-breakpoint
CREATE INDEX issues_project ON issues (projectId, createdAt);
--> statement-breakpoint
CREATE INDEX categories_project_position ON categories (projectId, position);
