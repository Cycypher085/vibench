ALTER TABLE issues RENAME COLUMN acceptanceCriteria TO extraRequirements;
--> statement-breakpoint
UPDATE issue_activities SET data = json_set(json_remove(data, '$.acceptanceCriteria'), '$.extraRequirements', json_extract(data, '$.acceptanceCriteria')) WHERE kind = 'created' AND json_type(data, '$.acceptanceCriteria') IS NOT NULL;
--> statement-breakpoint
UPDATE issue_activities SET data = json_set(data, '$.changes', json((SELECT json_group_array(json(CASE WHEN json_extract(value, '$.field') = 'acceptanceCriteria' THEN json_set(value, '$.field', 'extraRequirements') ELSE value END)) FROM json_each(issue_activities.data, '$.changes')))) WHERE kind = 'edited' AND EXISTS (SELECT 1 FROM json_each(issue_activities.data, '$.changes') WHERE json_extract(value, '$.field') = 'acceptanceCriteria');
--> statement-breakpoint
UPDATE prompts SET content = replace(content, 'acceptanceCriteria', 'extraRequirements') WHERE instr(content, 'acceptanceCriteria') > 0;
--> statement-breakpoint
UPDATE session_templates SET content = replace(content, 'acceptanceCriteria', 'extraRequirements') WHERE instr(content, 'acceptanceCriteria') > 0;
