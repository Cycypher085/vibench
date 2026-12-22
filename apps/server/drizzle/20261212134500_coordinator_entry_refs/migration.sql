-- Only structured references. Saved batches, attempts and the original tool arguments are history.
CREATE TEMP VIEW crd_old_refs AS
WITH arrays(src, rid, field, items) AS (
  SELECT 'entries', rowid, 'links', links FROM crd_entries
  UNION ALL
  SELECT 'decisions', rowid, 'links', links FROM crd_decisions
  UNION ALL
  SELECT 'flags', rowid, 'links', links FROM crd_flags
  UNION ALL
  SELECT 'questions', rowid, 'links', links FROM crd_questions
  UNION ALL
  SELECT 'content', e.rowid, f.key, f.value
  FROM crd_entries e, json_each(e.content) f
  WHERE f.type = 'array' AND (
    (e.kind = 'router.call' AND f.key = 'returned') OR
    (e.kind = 'worker.turn_end' AND f.key IN ('inferred', 'settlingRefused')) OR
    (e.kind = 'system.event' AND f.key = 'settlingRefused') OR
    (e.kind = 'system.event' AND e.content ->> 'event' = 'ended' AND f.key IN ('failed', 'handed', 'inHistory'))
  )
  UNION ALL
  SELECT 'notices', rowid, 'ref', json_array(ref) FROM crd_notices WHERE event = 'router_stopped'
), elements AS (
  SELECT src, rid, field, j.key AS pos, j.value AS ref,
    j.value GLOB '#[1-9]*' AND substr(j.value, 2) NOT GLOB '*[^0-9]*' AND instr(j.value, char(0)) = 0 AS old
  FROM arrays, json_each(items) j
), rewritten AS (
  SELECT src, rid, field,
    json_group_array(CASE WHEN old THEN 'E:' || substr(ref, 2) ELSE ref END) OVER whole AS refs,
    max(old) OVER whole AS found
  FROM elements
  WINDOW whole AS (PARTITION BY src, rid, field ORDER BY pos
    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
)
SELECT DISTINCT src, rid, field, refs FROM rewritten WHERE found;
--> statement-breakpoint
CREATE TEMP TABLE crd_rewritten_refs AS SELECT * FROM crd_old_refs;
--> statement-breakpoint
UPDATE crd_entries SET links = r.refs
FROM crd_rewritten_refs r WHERE r.src = 'entries' AND crd_entries.rowid = r.rid;
--> statement-breakpoint
UPDATE crd_decisions SET links = r.refs
FROM crd_rewritten_refs r WHERE r.src = 'decisions' AND crd_decisions.rowid = r.rid;
--> statement-breakpoint
UPDATE crd_flags SET links = r.refs
FROM crd_rewritten_refs r WHERE r.src = 'flags' AND crd_flags.rowid = r.rid;
--> statement-breakpoint
UPDATE crd_questions SET links = r.refs
FROM crd_rewritten_refs r WHERE r.src = 'questions' AND crd_questions.rowid = r.rid;
--> statement-breakpoint
UPDATE crd_notices SET ref = r.refs ->> 0
FROM crd_rewritten_refs r WHERE r.src = 'notices' AND crd_notices.rowid = r.rid;
--> statement-breakpoint
UPDATE crd_entries SET content = json_patch(content, r.patch)
FROM (
  SELECT rid, json_group_object(field, json(refs)) AS patch
  FROM crd_rewritten_refs WHERE src = 'content' GROUP BY rid
) r WHERE crd_entries.rowid = r.rid;
--> statement-breakpoint
CREATE TEMP TABLE crd_refs_check (remaining INTEGER CHECK (remaining = 0));
--> statement-breakpoint
INSERT INTO crd_refs_check SELECT count(*) FROM crd_old_refs;
--> statement-breakpoint
DROP TABLE crd_refs_check;
--> statement-breakpoint
DROP TABLE crd_rewritten_refs;
--> statement-breakpoint
DROP VIEW crd_old_refs;
