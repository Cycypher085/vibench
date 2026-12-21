-- One line for the official relay. Numbers and deadlines of earlier members are backfilled from
-- their own rows and nobody is queued or mailed by this migration. Trial members get no number.
ALTER TABLE members ADD COLUMN apply_seq INTEGER;
ALTER TABLE members ADD COLUMN first_expires_at INTEGER;
CREATE UNIQUE INDEX member_apply_seq ON members(apply_seq) WHERE apply_seq IS NOT NULL;

CREATE TABLE queue_meta (id INTEGER PRIMARY KEY CHECK(id=1), next_seq INTEGER NOT NULL);

-- Arrival number: order of the member rows; the first code's deadline: its own expiry, even if the code was
-- replaced later. Members only ever seen by a trial round are excluded from both.
UPDATE members SET apply_seq=(
  SELECT COUNT(*) FROM members o WHERE o.rowid<=members.rowid AND NOT EXISTS(
    SELECT 1 FROM grants g JOIN survey_trial_all t ON t.grant_id=g.id WHERE g.member_id=o.id))
WHERE NOT EXISTS(SELECT 1 FROM grants g JOIN survey_trial_all t ON t.grant_id=g.id WHERE g.member_id=members.id);
UPDATE members SET first_expires_at=(SELECT MIN(expires_at) FROM grants WHERE member_id=members.id)
WHERE apply_seq IS NOT NULL;
INSERT INTO queue_meta(id,next_seq) VALUES(1,COALESCE((SELECT MAX(apply_seq) FROM members),0)+1);

-- The relay's own count, as last reported. A figure older than three minutes is treated as unknown.
CREATE TABLE capacity_state (
 id INTEGER PRIMARY KEY CHECK(id=1),
 hostlimit INTEGER NOT NULL CHECK(hostlimit>=1),
 used INTEGER NOT NULL CHECK(used>=0),
 at INTEGER NOT NULL
);

CREATE TABLE queue (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 member_id TEXT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
 state TEXT NOT NULL CHECK(state IN ('unchecked','waiting','offering','held','timeout','failed')),
 queued_at INTEGER NOT NULL,
 pkey INTEGER NOT NULL,
 offer_id TEXT,
 hold_until INTEGER
);
CREATE INDEX queue_state ON queue(state);

-- Mail that is not a code: verification codes for "view my application" and the "your turn" notices.
CREATE TABLE notices (
 id TEXT PRIMARY KEY NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('proof','offer')),
 sealed TEXT,
 created_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('waiting','sending','accepted','manual','failed')),
 lease_id TEXT,
 lease_until INTEGER,
 next_attempt_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 first_attempt_at INTEGER,
 provider_id TEXT,
 error_class TEXT
);
CREATE INDEX notice_due ON notices(state,next_attempt_at);
CREATE INDEX notice_created ON notices(created_at);
CREATE INDEX notice_member ON notices(member_id,kind,created_at);

CREATE TABLE proofs (
 member_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 tries INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires_at);
