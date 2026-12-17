// A plan that names an artifact, on a host no Agent runs on (test/hosted-sandbox.test.ts: a plan's
// embedded preview on the hosted page). A plan and an artifact only come from a session: an Agent
// leaves plan mode or the Reporter hands them in. The hosted checks run neither, so the two are put
// into the host's own database, beside the running Server (SQLite in WAL mode takes a second
// writer): one of the Issue's HTML attachments, uploaded through the real API, becomes an artifact
// that was at `artifactPath`, and a plan's first version is added whose text the caller wrote to
// name that path. Only what the review page reads is written; the session, the request and the
// submission a real one has are left out (the page shows a plan whose session was deleted the same
// way). Rows as apps/server/src/db/schema.ts has them: a column added there that this must fill
// fails here, at the insert.
import { DatabaseSync } from 'node:sqlite';

export interface SeededPlan {
  /** The plan's item: the review page is /issues/<issue>/items/<itemId>/versions/1. */
  itemId: string;
  /** The artifact the attachment became. */
  artifactId: string;
}

export function seedPlanNamingAttachment(
  database: string,
  seed: {
    issueId: string;
    /** The attachment's name, as it was uploaded. */
    attachment: string;
    /** Where the artifact is said to have been on its device, absolute. */
    artifactPath: string;
    /** The plan's markdown and the file it is said to be in: its links are relative to that file's directory. */
    plan: string;
    planFilePath: string;
  },
): SeededPlan {
  const db = new DatabaseSync(database);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('BEGIN IMMEDIATE');
    const attached = db
      .prepare('SELECT id, fileId, createdAt FROM issue_attachments WHERE issueId = ? AND name = ?')
      .get(seed.issueId, seed.attachment) as { id: string; fileId: string; createdAt: string } | undefined;
    if (!attached) throw new Error(`issue ${seed.issueId} has no attachment ${seed.attachment}`);
    const now = new Date().toISOString();
    const itemId = `ii_seeded_plan_${Date.now()}`;
    const versionId = `iiv_seeded_artifact_${attached.id}`;
    db.prepare('DELETE FROM issue_attachments WHERE id = ?').run(attached.id);
    db.prepare(
      `INSERT INTO issue_items (id, issueId, type, name, lastVersion, createdAt, updatedAt)
       VALUES (?, ?, 'artifact', ?, 1, ?, ?)`,
    ).run(attached.id, seed.issueId, seed.attachment, attached.createdAt, now);
    db.prepare(
      `INSERT INTO issue_item_versions (id, issueItemId, version, content, fileId, annotations, createdAt, updatedAt)
       VALUES (?, ?, 1, '', ?, '[]', ?, ?)`,
    ).run(versionId, attached.id, attached.fileId, attached.createdAt, now);
    db.prepare('UPDATE files SET path = ? WHERE id = ?').run(seed.artifactPath, attached.fileId);
    db.prepare(`INSERT INTO issue_items (id, issueId, type, name, createdAt, updatedAt) VALUES (?, ?, 'plan', NULL, ?, ?)`).run(
      itemId,
      seed.issueId,
      now,
      now,
    );
    db.prepare(
      `INSERT INTO issue_item_versions (id, issueItemId, version, content, filePath, annotations, artifactVersions, createdAt, updatedAt)
       VALUES (?, ?, 1, ?, ?, '[]', ?, ?, ?)`,
    ).run(`iiv_seeded_plan_${Date.now()}`, itemId, seed.plan, seed.planFilePath, JSON.stringify({ [attached.id]: versionId }), now, now);
    db.exec('COMMIT');
    return { itemId, artifactId: attached.id };
  } finally {
    db.close();
  }
}
