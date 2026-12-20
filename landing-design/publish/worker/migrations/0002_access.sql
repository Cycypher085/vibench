-- No backfill. Only a fresh consented submission can create a member.
ALTER TABLE answers ADD COLUMN review TEXT;
ALTER TABLE answers ADD COLUMN email_key TEXT;
CREATE INDEX answer_lookup ON answers(email_key,id);
CREATE TABLE members (
 id TEXT PRIMARY KEY NOT NULL,
 email_key TEXT NOT NULL UNIQUE,
 recipient TEXT NOT NULL COLLATE NOCASE UNIQUE,
 consent_version INTEGER NOT NULL CHECK(consent_version>=2),
 relay_revision INTEGER NOT NULL DEFAULT 0,
 relay_state TEXT NOT NULL DEFAULT 'open' CHECK(relay_state IN ('open','registered','redeemed','suspended','unknown'))
);
CREATE TABLE grants (
 id TEXT PRIMARY KEY NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 answer_id INTEGER REFERENCES answers(id) ON DELETE SET NULL,
 expected_revision INTEGER NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 sealed_code TEXT,
 key_version TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','registered','closed'))
);
CREATE UNIQUE INDEX current_grant ON grants(member_id) WHERE state!='closed';
CREATE INDEX grant_expiry ON grants(expires_at) WHERE state!='closed';
CREATE TABLE mail_jobs (
 id TEXT PRIMARY KEY NOT NULL,
 grant_id TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('first','resend')),
 sender TEXT NOT NULL,
 template_version INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('waiting','claimed','ready','sending','accepted','manual','failed','cancelled')),
 lease_id TEXT,
 lease_until INTEGER,
 next_attempt_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 first_attempt_at INTEGER,
 payload_hash TEXT,
 provider_id TEXT,
 error_class TEXT
);
CREATE UNIQUE INDEX active_job ON mail_jobs(grant_id) WHERE state IN ('waiting','claimed','ready','sending');
CREATE INDEX mail_budget ON mail_jobs(created_at);
CREATE INDEX mail_attempts ON mail_jobs(first_attempt_at);
CREATE INDEX mail_due ON mail_jobs(state,next_attempt_at);
CREATE INDEX grant_jobs ON mail_jobs(grant_id);
CREATE TABLE sync_nonces (nonce TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX nonce_expiry ON sync_nonces(expires_at);

CREATE TRIGGER close_jobs AFTER UPDATE OF state ON grants WHEN NEW.state='closed'
BEGIN
 UPDATE mail_jobs SET state='cancelled',lease_id=NULL,lease_until=NULL
 WHERE grant_id=NEW.id AND state IN ('waiting','claimed','ready','sending');
END;

CREATE TRIGGER invalidate_grants AFTER UPDATE OF relay_revision ON members
WHEN NEW.relay_state!='registered'
BEGIN
 UPDATE grants SET state='closed',sealed_code=NULL WHERE member_id=NEW.id AND state!='closed';
END;

-- After verified withdrawal retain only a deny-list digest to prevent anonymous re-enrollment.
CREATE TABLE withdrawn (email_key TEXT PRIMARY KEY NOT NULL);
CREATE TRIGGER erase_member BEFORE DELETE ON members
BEGIN
 SELECT RAISE(ABORT,'suspend first') WHERE OLD.relay_state!='suspended';
 INSERT INTO withdrawn(email_key) VALUES(OLD.email_key);
 DELETE FROM answers WHERE email=OLD.recipient COLLATE NOCASE;
END;
