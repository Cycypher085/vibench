CREATE TABLE hosts (
 id TEXT PRIMARY KEY NOT NULL, credentialHash TEXT NOT NULL, note TEXT NOT NULL, joinedAt TEXT NOT NULL,
 revokedAt TEXT, lastSeenAt TEXT, bytesUp INTEGER NOT NULL DEFAULT 0, bytesDown INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE invites (
 id TEXT PRIMARY KEY NOT NULL, tokenHash TEXT NOT NULL UNIQUE, note TEXT NOT NULL, createdAt TEXT NOT NULL,
 expiresAt TEXT NOT NULL, usedAt TEXT, revokedAt TEXT, hostId TEXT REFERENCES hosts(id)
);
PRAGMA user_version = 1;
