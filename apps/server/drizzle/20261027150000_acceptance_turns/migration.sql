ALTER TABLE acceptance_submissions ADD COLUMN turnKey integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE acceptance_submissions ADD COLUMN invalidatedAt text;
--> statement-breakpoint
UPDATE acceptance_submissions AS a SET turnKey = COALESCE((
 SELECT i.id FROM session_items i WHERE i.sessionId=a.sessionId AND i.kind='user_message'
 AND i.createdAt<=a.createdAt AND COALESCE(json_extract(i.data,'$.origin'),'') NOT IN ('auto_resume','usage_limit_auto','usage_limit_manual')
 ORDER BY i.id DESC LIMIT 1
),0);
--> statement-breakpoint
UPDATE acceptance_submissions AS a SET invalidatedAt = a.createdAt
 WHERE a.settledAt IS NULL AND EXISTS (SELECT 1 FROM sessions s WHERE s.id=a.sessionId AND s.source<>'acceptance')
 AND EXISTS (SELECT 1 FROM session_items i WHERE i.sessionId=a.sessionId AND i.id>a.turnKey AND (
  (i.kind='user_message' AND COALESCE(json_extract(i.data,'$.origin'),'') NOT IN ('auto_resume','usage_limit_auto','usage_limit_manual'))
  OR (i.kind='turn_end' AND json_extract(i.data,'$.outcome') IN ('error','interrupted'))
  OR (i.kind='session_ended' AND json_extract(i.data,'$.reason')='failed')
 ));
