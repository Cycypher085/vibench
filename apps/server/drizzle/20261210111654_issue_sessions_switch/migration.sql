-- The switch (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md 问题 3「切换时写定」, B9): every row of sessions
-- is from before it and read only from now on. What the old module did at a start, at a device's hello and before a
-- read is done here a last time. Each statement's changed rows go to the log (vibench:logs).
-- vibench:logs interrupted_lost
-- Still starting or running: the process went with the old module (its reconcile's markInterrupted), lost.
UPDATE `sessions` SET `status` = 'interrupted', `endReason` = 'lost', `turnActive` = 0, `backgroundTasks` = 0,
  `backgroundWaitSince` = NULL, `interruptPending` = 0, `autoResume` = NULL, `idleSince` = NULL, `release` = NULL,
  `compaction` = NULL, `updatedAt` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE `status` IN ('starting', 'running');--> statement-breakpoint
-- vibench:logs messages_unknown
-- A message still being sent: nobody knows whether it got to the agent (markPendingMessagesUnknown, DELIVERY_UNKNOWN).
UPDATE `session_items` SET `data` = json_set(`data`, '$.delivery', 'unknown', '$.error', 'Server 重启，不确定这条消息有没有送到 claude'),
  `updatedAt` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE `kind` = 'user_message' AND json_extract(`data`, '$.delivery') = 'pending';--> statement-breakpoint
-- vibench:logs answers_unknown
-- An answer to a question still being sent: the same (recoverQuestionDeliveries, markAnswerDelivery).
UPDATE `session_items` SET `data` = json_set(`data`, '$.answerDelivery', 'unknown'), `updatedAt` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE `kind` = 'request' AND json_extract(`data`, '$.answerDelivery') = 'pending'
    AND json_extract(`data`, '$.state') = 'pending' AND json_extract(`data`, '$.request.kind') = 'question';--> statement-breakpoint
-- vibench:logs requests_cancelled
-- A question or permission request still waiting: nothing can answer it any more, cancelled as the old module's
-- withdrawPending cancels them when a session stops (the state alone; the submission and delivery stay). A plan's
-- request stays: its state is its version's (I10).
UPDATE `session_items` SET `data` = json_set(`data`, '$.state', 'cancelled'), `updatedAt` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE `kind` = 'request' AND json_extract(`data`, '$.state') = 'pending' AND json_extract(`data`, '$.request.kind') <> 'plan';--> statement-breakpoint
-- vibench:removes-rows session_events
-- The raw events: only on the devices from now on (问题 4); the backup made before this migration keeps them.
DROP TABLE `session_events`;
