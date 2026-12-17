ALTER TABLE `issues` ADD `attentionReportId` text;--> statement-breakpoint
DROP INDEX IF EXISTS `submissions_session`;--> statement-breakpoint
ALTER TABLE `submissions` DROP COLUMN `turnKey`;--> statement-breakpoint
CREATE INDEX `submissions_session` ON `submissions` (`sessionId`);--> statement-breakpoint
-- The report behind an attention that is waiting now: one the issue's applied reports raised at
-- the moment it applied (reports.ts), its follow-up failed to start (finishFollowUp), or a merge it
-- reported was kept (keepMerge, the session's latest applied report). The newest when several match.
-- Attentions none of them raised (a turn without a report, one restored after the queue) get none.
UPDATE `issues` SET `attentionReportId` = (
  SELECT r.`id` FROM `session_reports` r
  WHERE r.`issueId` = `issues`.`id` AND r.`status` = 'applied' AND (
    r.`appliedAt` = `issues`.`attentionSince`
    OR r.`followUpAt` = `issues`.`attentionSince`
    OR (
      json_extract(r.`outcome`, '$.merge') = 'kept' AND json_extract(r.`outcome`, '$.attention') = `issues`.`attentionReason`
      AND r.`id` = (
        SELECT latest.`id` FROM `session_reports` latest WHERE latest.`sessionId` = r.`sessionId` AND latest.`status` = 'applied'
        ORDER BY latest.`appliedAt` DESC, latest.`id` DESC LIMIT 1
      )
    )
  )
  ORDER BY r.`appliedAt` DESC, r.`id` DESC LIMIT 1
)
WHERE `attentionReason` IN ('turn_end', 'development_done', 'acceptance_passed', 'acceptance_needs_user', 'acceptance_failed', 'acceptance_missing', 'review_missing', 'merge_incomplete', 'merge_verification_failed', 'merge_needs_user', 'plan');--> statement-breakpoint
-- A reply no longer lists the artifacts of its turn: the snapshot was taken before Reporter ran.
UPDATE `issue_activities` SET `data` = json_remove(`data`, '$.submissions') WHERE `kind` = 'agent_reply' AND json_type(`data`, '$.submissions') IS NOT NULL;
