-- background_stopped is no attention reason any more (kb/plans/2026-11-19-background-stop-not-attention.md):
-- an issue still waiting with it settles by the report that raised it, as the turn would settle now; no
-- follow-up is started. A verdict that waits for the user's confirmation takes the issue to In Review first.
UPDATE issues SET
  status = 'pending_acceptance',
  categoryId = (SELECT c.id FROM categories c WHERE c.projectId = issues.projectId AND c.type = 'in_review' ORDER BY c.position, c.id LIMIT 1)
WHERE attentionReason = 'background_stopped' AND toMergeAt IS NULL
  AND EXISTS (SELECT 1 FROM session_reports r WHERE r.id = issues.attentionReportId AND r.verification = 'done' AND r.verdict IN ('needs_user', 'pass'))
  AND EXISTS (SELECT 1 FROM categories c WHERE c.projectId = issues.projectId AND c.type = 'in_review');--> statement-breakpoint
UPDATE issues SET
  attentionReason = COALESCE((
    SELECT CASE
      WHEN r.verification = 'done' AND r.verdict = 'needs_user' THEN 'verification_needs_user'
      WHEN r.verification = 'done' AND r.verdict = 'pass' THEN 'verification_passed'
      WHEN r.verification = 'done' AND r.verdict = 'fail' THEN 'verification_failed'
      WHEN r.development = 'done' THEN 'development_done'
      ELSE 'turn_end'
    END
    FROM session_reports r WHERE r.id = issues.attentionReportId
  ), 'turn_end'),
  attentionNote = NULL
WHERE attentionReason = 'background_stopped';--> statement-breakpoint
UPDATE issues SET shelvedReason = 'turn_end' WHERE shelvedReason = 'background_stopped';--> statement-breakpoint
UPDATE session_reports SET outcome = CASE
  WHEN verification = 'done' AND verdict IS NOT NULL THEN json_object('verdict', verdict)
  WHEN development = 'done' THEN json_object('attention', 'development_done')
  ELSE json_object('attention', 'turn_end')
END
WHERE json_extract(outcome, '$.attention') = 'background_stopped';--> statement-breakpoint
UPDATE appearance_settings SET settings = json_remove(settings, '$.reasons.background_stopped')
WHERE json_type(settings, '$.reasons.background_stopped') IS NOT NULL;
