-- No FK to erasable business rows. A withdrawal cannot replenish either budget.
CREATE TABLE survey_trial (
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
INSERT INTO survey_trial(id,state) VALUES(1,'locked');

CREATE TRIGGER trial_no_delete BEFORE DELETE ON survey_trial
BEGIN SELECT RAISE(ABORT,'trial retained'); END;
CREATE TRIGGER trial_no_replace BEFORE INSERT ON survey_trial
BEGIN SELECT RAISE(ABORT,'trial retained'); END;

CREATE TRIGGER trial_transition BEFORE UPDATE ON survey_trial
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
CREATE TRIGGER trial_lease AFTER UPDATE OF state ON mail_jobs
WHEN NEW.state IN ('claimed','ready') AND EXISTS(
 SELECT 1 FROM survey_trial WHERE state='queued' AND job_id=NEW.id AND grant_id=NEW.grant_id)
BEGIN
 UPDATE survey_trial SET
   claimed_at=CASE WHEN NEW.state='claimed' THEN CAST(round(unixepoch('subsec')*1000) AS INTEGER) ELSE claimed_at END,
   registered_at=CASE WHEN NEW.state='ready' THEN CAST(round(unixepoch('subsec')*1000) AS INTEGER) END;
END;

CREATE TRIGGER trial_consume AFTER UPDATE OF first_attempt_at ON mail_jobs
WHEN NEW.first_attempt_at IS NOT NULL AND EXISTS(
 SELECT 1 FROM survey_trial WHERE job_id=NEW.id OR grant_id=NEW.grant_id)
BEGIN
 UPDATE survey_trial SET state='spent',attempted_at=NEW.first_attempt_at
 WHERE state='queued' AND job_id=NEW.id AND grant_id=NEW.grant_id;
 SELECT RAISE(ABORT,'trial not consumed') WHERE changes()!=1;
END;
