ALTER TABLE `crd_workers` ADD `taken_over_at` text;--> statement-breakpoint
ALTER TABLE `crd_workers` ADD `takeover_asked` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Preserve the previous latest-input rule once, including inputs waiting for delivery.
UPDATE crd_workers AS w
SET taken_over_at = (
  SELECT CASE WHEN e.kind = 'user.message' AND json_extract(e.content, '$.via') = 'session' THEN e.at END
  FROM crd_entries AS e
  WHERE e.coordinator_id = w.coordinator_id AND e.seq > coalesce(w.tasks_after, 0)
    AND ((e.input_id IS NOT NULL AND e.input_session IN (
      SELECT s.session_id FROM crd_worker_sessions AS s WHERE s.coordinator_id = w.coordinator_id AND s.name = w.name
    )) OR (e.held IN ('attachments', 'worker') AND
      (e."to" = w.name OR (e.kind = 'system.event' AND json_extract(e.content, '$.worker') = w.name))))
  ORDER BY e.seq DESC LIMIT 1
)
WHERE w.status = 'active';--> statement-breakpoint
UPDATE crd_workers SET takeover_asked = 1 WHERE taken_over_at IS NOT NULL;
