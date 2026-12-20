CREATE TABLE members (
 id TEXT PRIMARY KEY NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('active','suspended')),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 0 AND 9007199254740991),
 currentGrantId TEXT,
 FOREIGN KEY(id, currentGrantId) REFERENCES member_invites(memberId, grantId)
);
CREATE TABLE member_invites (
 grantId TEXT PRIMARY KEY NOT NULL,
 memberId TEXT NOT NULL REFERENCES members(id),
 inviteId TEXT NOT NULL UNIQUE REFERENCES invites(id),
 revision INTEGER NOT NULL,
 UNIQUE(memberId, grantId),
 UNIQUE(memberId, revision)
);
CREATE INDEX invites_by_host ON invites(hostId) WHERE hostId IS NOT NULL;
CREATE TABLE member_events (
 id INTEGER PRIMARY KEY,
 memberId TEXT NOT NULL REFERENCES members(id),
 revision INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('open','suspended','redeemed')),
 action TEXT NOT NULL,
 createdAt TEXT NOT NULL,
 syncedAt TEXT,
 UNIQUE(memberId, revision)
);
CREATE INDEX pending_events ON member_events(id) WHERE syncedAt IS NULL;
PRAGMA user_version = 2;
