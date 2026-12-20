-- No FK to erasable business rows. A withdrawal cannot replenish either budget.
CREATE TABLE survey_trial_current (
 id INTEGER PRIMARY KEY CHECK(id=1),
 state TEXT NOT NULL CHECK(state IN ('locked','armed','queued','spent','stopped','public')),
 round_id TEXT, binding TEXT, starts_at INTEGER, ends_at INTEGER,
 grant_id TEXT, job_id TEXT, queued_at INTEGER,
 claimed_at INTEGER, registered_at INTEGER, attempted_at INTEGER, stopped_at INTEGER,
 CHECK((state IN ('stopped','public')) = (stopped_at IS NOT NULL)),
 CHECK((state NOT IN ('armed','queued','spent') OR round_id IS NOT NULL)
   AND (state!='locked' OR round_id IS NULL)),
 CHECK((round_id IS NULL AND binding IS NULL AND starts_at IS NULL AND ends_at IS NULL)
    OR (round_id IS NOT NULL AND length(round_id)=36 AND binding IS NOT NULL
        AND length(binding)=64 AND binding NOT GLOB '*[^0-9a-f]*'
        AND starts_at IS NOT NULL AND ends_at IS NOT NULL
        AND starts_at>0 AND ends_at-starts_at BETWEEN 1 AND 600000)),
 CHECK((queued_at IS NULL AND job_id IS NULL AND grant_id IS NULL AND state NOT IN ('queued','spent'))
    OR (queued_at IS NOT NULL AND round_id IS NOT NULL AND queued_at>=starts_at AND queued_at<ends_at
        AND job_id IS NOT NULL AND grant_id IS NOT NULL AND length(job_id)=36 AND length(grant_id)=36
        AND state NOT IN ('locked','armed'))),
 CHECK(claimed_at IS NULL OR (queued_at IS NOT NULL AND claimed_at>=queued_at AND claimed_at<ends_at)),
 CHECK(registered_at IS NULL OR (claimed_at IS NOT NULL AND registered_at>=claimed_at AND registered_at<ends_at)),
 CHECK((attempted_at IS NULL AND state!='spent') OR
   (attempted_at IS NOT NULL AND state IN ('spent','stopped','public') AND registered_at IS NOT NULL
    AND attempted_at>=registered_at AND attempted_at+10000<ends_at))
) STRICT;
-- Only migrate an idle installation. Leave the original controls and triggers intact.
INSERT INTO survey_trial_current(id,state)
VALUES(1,(SELECT 'locked' FROM survey_trial a JOIN survey_trial_next b ON b.id=a.id
 WHERE a.id=1 AND a.state IN ('locked','stopped') AND b.state IN ('locked','stopped')));

CREATE TRIGGER second_trial_frozen BEFORE UPDATE ON survey_trial_next
BEGIN SELECT RAISE(ABORT,'second trial archived'); END;

CREATE VIEW survey_trial_all AS
 SELECT * FROM survey_trial_history
 UNION ALL
 SELECT job_id,grant_id,queued_at,attempted_at FROM survey_trial_current;

-- Limit two admits only the released original member. A stopped second round
-- must be provably pre-attempt, and its registration must be released separately.
CREATE VIEW trial_released_member AS
 SELECT g.member_id, a.job_id first_job, b.job_id second_job,
   CASE WHEN b.state='locked' THEN g.expected_revision+2 ELSE h.expected_revision+2 END revision
 FROM survey_trial a JOIN survey_trial_next b ON b.id=a.id
 JOIN mail_jobs j ON j.id=a.job_id AND j.grant_id=a.grant_id
 JOIN grants g ON g.id=a.grant_id
 LEFT JOIN mail_jobs k ON k.id=b.job_id AND k.grant_id=b.grant_id
 LEFT JOIN grants h ON h.id=b.grant_id AND h.member_id=g.member_id
 WHERE a.state='stopped' AND j.kind='first' AND j.state='manual' AND j.error_class='uncertain'
   AND j.provider_id IS NULL AND j.attempts=1 AND j.first_attempt_at=a.attempted_at
   AND g.state='closed' AND g.sealed_code IS NULL
   AND (b.state='locked' OR (
     b.state='stopped' AND b.registered_at IS NOT NULL AND b.attempted_at IS NULL
     AND k.kind='first' AND k.state='manual' AND k.error_class='uncertain'
     AND k.provider_id IS NULL AND k.payload_hash IS NULL AND k.attempts=0 AND k.first_attempt_at IS NULL
     AND g.expected_revision=0 AND h.expected_revision=2 AND h.state='closed' AND h.sealed_code IS NULL));

CREATE TRIGGER current_trial_distinct BEFORE UPDATE ON survey_trial_current
WHEN EXISTS(SELECT 1 FROM survey_trial WHERE round_id=NEW.round_id OR binding=NEW.binding
 OR job_id=NEW.job_id OR grant_id=NEW.grant_id)
 OR EXISTS(SELECT 1 FROM survey_trial_next WHERE round_id=NEW.round_id OR binding=NEW.binding
 OR job_id=NEW.job_id OR grant_id=NEW.grant_id)
BEGIN SELECT RAISE(ABORT,'trial identity reused'); END;

CREATE TRIGGER current_trial_no_delete BEFORE DELETE ON survey_trial_current
BEGIN SELECT RAISE(ABORT,'trial retained'); END;
CREATE TRIGGER current_trial_no_replace BEFORE INSERT ON survey_trial_current
BEGIN SELECT RAISE(ABORT,'trial retained'); END;

CREATE TRIGGER current_trial_transition BEFORE UPDATE ON survey_trial_current
WHEN NOT (
 ((OLD.state='locked' AND NEW.state IN ('armed','stopped'))
 OR (OLD.state='armed' AND NEW.state IN ('queued','stopped'))
 OR (OLD.state='queued' AND NEW.state IN ('queued','spent','stopped'))
 OR (OLD.state='spent' AND NEW.state='stopped')
 OR (OLD.state='stopped' AND NEW.state='public'))
 AND (NEW.state='armed' OR (NEW.round_id IS OLD.round_id AND NEW.binding IS OLD.binding
   AND NEW.starts_at IS OLD.starts_at AND NEW.ends_at IS OLD.ends_at))
 AND (OLD.state='armed' OR (NEW.job_id IS OLD.job_id AND NEW.grant_id IS OLD.grant_id AND NEW.queued_at IS OLD.queued_at))
 AND (NEW.state='queued' OR (NEW.claimed_at IS OLD.claimed_at AND NEW.registered_at IS OLD.registered_at))
 AND (NEW.state='spent' OR NEW.attempted_at IS OLD.attempted_at)
 AND (NEW.state='stopped' OR NEW.stopped_at IS OLD.stopped_at)
)
BEGIN SELECT RAISE(ABORT,'invalid trial transition'); END;

-- Lease changes and attempt stamps commit with the job, even if the caller crashes.
CREATE TRIGGER current_trial_lease AFTER UPDATE OF state ON mail_jobs
WHEN NEW.state IN ('claimed','ready') AND EXISTS(
 SELECT 1 FROM survey_trial_current WHERE state='queued' AND job_id=NEW.id AND grant_id=NEW.grant_id)
BEGIN
 UPDATE survey_trial_current SET
   claimed_at=CASE WHEN NEW.state='claimed' THEN CAST(round(unixepoch('subsec')*1000) AS INTEGER) ELSE claimed_at END,
   registered_at=CASE WHEN NEW.state='ready' THEN CAST(round(unixepoch('subsec')*1000) AS INTEGER) END;
END;

CREATE TRIGGER current_trial_consume AFTER UPDATE OF first_attempt_at ON mail_jobs
WHEN NEW.first_attempt_at IS NOT NULL AND EXISTS(
 SELECT 1 FROM survey_trial_current WHERE job_id=NEW.id OR grant_id=NEW.grant_id)
BEGIN
 UPDATE survey_trial_current SET state='spent',attempted_at=NEW.first_attempt_at
 WHERE state='queued' AND job_id=NEW.id AND grant_id=NEW.grant_id;
 SELECT RAISE(ABORT,'trial not consumed') WHERE changes()!=1;
END;
