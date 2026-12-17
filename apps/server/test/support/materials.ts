// An issue's materials written as rows (domain/issue-materials.ts reads them; vibench tree and the
// session note list them): what reports and uploads leave behind, and what only old data has — a
// verification plan, a verification without its report, an invalidated one, an artifact's version no
// submission brought. Ids are made up; a file's bytes are its name, an artifact version's its name and
// version, so two versions of one artifact never have the same bytes (a report would not make the second).
import { createHash } from 'node:crypto';
import { files, issueAttachments, issueItemVersions, issueItems, type SubmissionFileRole, submissionFiles, submissions } from '../../src/db/schema.ts';
import type { TestServer } from './harness.ts';

/** The plan's file: both versions were written to the same one, as Claude's plan mode does. */
const PLAN_FILE = '/Users/me/.claude/plans/filter-tree.md';

/** Writes rows for the issue, as made by its session; minutes order them. */
export function materialsWriter(server: TestServer, issueId: string, sessionId: string) {
  const db = server.runtime.db;
  let made = 0;
  const id = (prefix: string) => `${prefix}_tree${++made}`;
  const time = (minute: number) => `2026-11-20T00:${String(minute).padStart(2, '0')}:00.000Z`;
  const items = new Map<string, string>();

  function file(name: string, minute: number, text = name): string {
    const fileId = id('fil');
    const bytes = Buffer.from(text);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    db.insert(files).values({ id: fileId, issueId, name, mime: 'text/plain', size: bytes.length, sha256, bytes, createdAt: time(minute) }).run();
    return fileId;
  }

  function attachment(name: string, minute: number) {
    db.insert(issueAttachments).values({ id: id('ii'), issueId, name, fileId: file(name, minute), createdAt: time(minute) }).run();
  }

  function item(type: 'plan' | 'artifact', name: string | null, minute: number): string {
    const key = `${type}:${name}`;
    const known = items.get(key);
    if (known) return known;
    const itemId = id('ii');
    db.insert(issueItems).values({ id: itemId, issueId, type, name, createdAt: time(minute), updatedAt: time(minute) }).run();
    items.set(key, itemId);
    return itemId;
  }

  function version(itemId: string, number: number, minute: number, fields: Partial<typeof issueItemVersions.$inferInsert> = {}): void {
    db.insert(issueItemVersions).values({ id: id('iiv'), issueItemId: itemId, version: number, content: '', annotations: [], sessionId, createdAt: time(minute), updatedAt: time(minute), ...fields }).run();
  }

  /** A submission and its files in their roles, each role in the order given. */
  function submission(kind: 'verification' | 'review' | 'artifacts', number: number, minute: number, fields: Partial<typeof submissions.$inferInsert>, linked: [string, SubmissionFileRole][]): void {
    const submissionId = id('sub');
    db.insert(submissions).values({ id: submissionId, issueId, sessionId, kind, number, createdAt: time(minute), ...fields }).run();
    const positions = new Map<SubmissionFileRole, number>();
    for (const [fileId, role] of linked) {
      const position = positions.get(role) ?? 0;
      positions.set(role, position + 1);
      db.insert(submissionFiles).values({ submissionId, fileId, role, position }).run();
    }
  }

  /** An artifacts submission: each name is the next version of its artifact. */
  function artifacts(number: number, title: string, names: string[], minute: number): void {
    const linked = names.map((name): [string, SubmissionFileRole] => {
      const itemId = item('artifact', name, minute);
      const versions = db.select().from(issueItemVersions).all().filter(row => row.issueItemId === itemId).length;
      const fileId = file(name, minute, artifactBytes(name, versions + 1));
      version(itemId, versions + 1, minute, { fileId });
      return [fileId, 'artifact'];
    });
    submission('artifacts', number, minute, { title }, linked);
  }

  return { file, attachment, item, version, submission, artifacts };
}

/** What the file of an artifact's version holds in these rows. */
function artifactBytes(name: string, version: number): string {
  return `${name} v${version}`;
}

/**
 * An issue with two rounds of design and everything around them: an attachment, two versions of the
 * plan, two artifacts submissions that both have layout-a.html, an artifact's version no submission
 * brought, an old verification with its verification plan and three pieces of evidence, a verification
 * without its report, an invalidated one, and a Code Review.
 */
export function seedMaterials(server: TestServer, issueId: string, sessionId: string) {
  const write = materialsWriter(server, issueId, sessionId);
  const old = write.item('artifact', 'old-shot.png', 0);
  write.version(old, 1, 0, { fileId: write.file('old-shot.png', 0, artifactBytes('old-shot.png', 1)) });
  write.attachment('mobile-reference.png', 1);
  const plan = write.item('plan', null, 2);
  write.version(plan, 1, 2, { content: '# v1\n', filePath: PLAN_FILE, decision: 'revise', decidedAt: '2026-11-20T00:03:00.000Z' });
  write.version(plan, 2, 3, { content: '# v2\n', filePath: PLAN_FILE });
  write.artifacts(1, '第一轮布局', ['layout-a.html', 'layout-b.html'], 4);
  write.artifacts(2, '手机筛选细化', ['layout-a.html'], 5);
  write.submission('verification', 1, 6, { verdict: 'fail' }, [
    [write.file('verification-list.md', 6), 'verification_plan'],
    [write.file('verification-report.md', 6), 'report'],
    [write.file('step-2.png', 6), 'evidence'],
    [write.file('step-1.png', 6), 'evidence'],
    [write.file('log.txt', 6), 'evidence'],
  ]);
  write.submission('verification', 2, 7, { verdict: 'needs_user', confirmItems: ['手机上看一眼'] }, [[write.file('phone.png', 7), 'evidence']]);
  write.submission('verification', 3, 8, { verdict: 'pass', invalidatedAt: '2026-11-20T00:09:00.000Z' }, [[write.file('verification-report.md', 8), 'report']]);
  write.submission('review', 1, 9, { conclusion: '没有问题' }, [
    [write.file('review-report.md', 9), 'report'],
    [write.file('diff.txt', 9), 'evidence'],
  ]);
  return write;
}
