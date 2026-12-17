-- Repair logical-turn identities that treated detached answers/reviews as new instructions.
-- Rebase the stored key, not the upload timestamp: late uploads keep their original turn.
UPDATE acceptance_submissions AS a SET turnKey = COALESCE((
 SELECT i.id FROM session_items i WHERE i.sessionId=a.sessionId AND i.kind='user_message'
 AND i.id<=a.turnKey AND COALESCE(json_extract(i.data,'$.origin'),'') NOT IN
 ('auto_resume','usage_limit_auto','usage_limit_manual','question_answer','plan_review')
 ORDER BY i.id DESC LIMIT 1
),0)
 WHERE a.settledAt IS NULL AND EXISTS (SELECT 1 FROM sessions s WHERE s.id=a.sessionId AND s.source<>'acceptance');
--> statement-breakpoint
-- Recompute pending ordinary batches: undo detached-only invalidations, preserve real failures,
-- and add stopped/halted (Claude and Codex timeline shapes) missed by migration ③.
UPDATE acceptance_submissions AS a SET invalidatedAt = CASE WHEN EXISTS (
 SELECT 1 FROM session_items i WHERE i.sessionId=a.sessionId AND i.id>a.turnKey AND (
  (i.kind='user_message' AND COALESCE(json_extract(i.data,'$.origin'),'') NOT IN
   ('auto_resume','usage_limit_auto','usage_limit_manual','question_answer','plan_review'))
  OR (i.kind='turn_end' AND json_extract(i.data,'$.outcome') IN ('error','interrupted'))
  OR (i.kind='session_ended' AND json_extract(i.data,'$.reason') IN ('failed','stopped','halted'))
  OR (i.kind='session_interrupted' AND json_extract(i.data,'$.reason')='halted')
 )) THEN COALESCE(a.invalidatedAt,a.createdAt) ELSE NULL END
 WHERE a.settledAt IS NULL AND EXISTS (SELECT 1 FROM sessions s WHERE s.id=a.sessionId AND s.source<>'acceptance');
