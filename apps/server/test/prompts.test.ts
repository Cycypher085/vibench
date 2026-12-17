import { afterEach, describe, expect, it } from '@vibench/test-kit';
import { eq, inArray } from 'drizzle-orm';
import { PromptService, REPORTER_DEFAULT } from '../src/domain/prompts.ts';
import { type NoteSubject, verificationInput, reporterInput, reviewInput, systemInput, templateFacts } from '../src/domain/prompt-inputs.ts';
import { CATALOG, composeLaunch } from '@vibench/prompts';
import type { Tx } from '../src/db/client.ts';
import { files, sessionItems, sessions, submissionFiles, submissions } from '../src/db/schema.ts';
import type { SessionRow } from '../src/domain/views.ts';
import { addSession, reportFixture, T } from './support/report-fixture.ts';
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});
function fixture() {
  const f = reportFixture();
  cleanup.push(() => f.db.$client.close());
  return f;
}
/** The session note of a session added to the fixture's issue now. */
function sessionNote(db: Tx, subject: NoteSubject): string | null {
  return composeLaunch({ message: { kind: 'manual', text: 'work' }, system: systemInput(db, '', 'i', null, subject) }).sessionNote;
}
/** The Reporter's prompt for a session of the fixture's issue; with template, only those variables. */
function reporterText(db: Tx, session: SessionRow, template?: string): string {
  const input = reporterInput(db, '', 'i', session, '/bin/vibench');
  return composeLaunch({ message: template === undefined ? input : { ...input, template } }).text;
}
const VERIFICATION_PROMPT_DEFAULT = CATALOG.verification.content;
const REVIEW_PROMPT_DEFAULT = CATALOG.review.content;
describe('Reporter prompts and session instructions', () => {
  it.each(['start', 'execute', 'manual', 'review', 'verification'] as const)(
    '%s note points to CLI usage and leaves submissions to the Reporter',
    (source) => {
      const { db } = fixture();
      const note = sessionNote(db, {
        name: source,
        title: null,
        goal: null,
        deviceId: 'd',
        cli: '/bin/vibench',
        source,
        planMode: false,
        cwd: '/repo',
      });
      expect(note).toContain('/bin/vibench skill');
      expect(note).not.toMatch(
        /handoff|artifact upload|verification (plan|submit)|review submit|self-verification|report --/i,
      );
    },
  );
  it('classifies human-facing file delivery as none even when files were written or committed', () => {
    const { db, subject } = fixture();
    const prompt = reporterText(db, subject);
    expect(prompt).toContain('Only creating or updating human-facing deliverables');
    expect(prompt).toContain('without changing project code or configuration is development none');
    expect(prompt).toContain('even when files were written, packaged or committed');
    expect(prompt).toContain('A ZIP explicitly requested as the final deliverable is an artifact');
  });
  it('keeps the planning instruction', () => {
    const { db } = fixture();
    expect(
      sessionNote(db, {
        name: 'planning',
        title: null,
        goal: null,
        deviceId: 'd',
        cli: '/bin/vibench',
        source: 'start',
        planMode: true,
        cwd: '/repo',
      }),
    ).toContain('Vibench keeps the plan');
  });
  it('lists Reporter in place of the removed prompts, and uses Sonnet', () => {
    const { db } = fixture();
    const prompts = new PromptService(
      db,
      () => new Date(T),
      () => '/bin/vibench',
    );
    expect(prompts.list('').prompts.map((p) => p.key)).toEqual([
      'planning', 'design', 'execute',
      'merge',
      'rebase',
      'session_note',
      'rework',
      'reporter',
      'review',
      'verification',
    ]);
    expect(REPORTER_DEFAULT).toEqual({ agent: 'claude', model: 'claude-sonnet-5-5', effort: null });
    for (const prompt of prompts.list('').prompts)
      expect(prompts.preview('', prompt.key, prompt.defaultContent)).not.toMatch(/\{\{/);
  });
  it('renders the first message and just the user messages of the latest completed turn', () => {
    const { db, subject } = fixture();
    db.insert(sessionItems)
      .values({
        sessionId: subject.id,
        kind: 'user_message',
        data: { kind: 'user_message', text: '  原样消息 {{issueId}}  ', delivery: 'delivered' },
        createdAt: T,
        updatedAt: T,
      })
      .run();
    db.insert(sessionItems)
      .values({
        sessionId: subject.id,
        kind: 'turn_end',
        data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' },
        createdAt: T,
        updatedAt: T,
      })
      .run();
    const prompt = reporterText(db, subject);
    expect(prompt).toContain('  原样消息 {{issueId}}  ');
    expect(prompt).toContain('First message:\nwork');
    expect(prompt).toContain('/bin/vibench report --development');
    expect(prompt).toContain('not judge whether evidence is correct');
  });
  it('defines verification by relevant checks and evidence for UI and non-UI changes', () => {
    const { db, subject } = fixture();
    const prompt = reporterText(db, subject);
    expect(prompt).toContain('checked its work against its goal and left evidence files');
    expect(prompt).toContain('actual page inspection in the app or stories, with screenshots');
    expect(prompt).toContain('report --verification none even with browser tests or logs');
    expect(prompt).toContain('Only turns without UI changes');
    expect(prompt).toContain('tests covering the changed behavior');
    expect(prompt).toContain('typecheck, builds and suites not covering the change are none');
    expect(prompt).toContain('Partial checking counts as done only after these evidence requirements are met');
    expect(prompt).toContain('--evidence for screenshots and logs');
    expect(prompt).toContain('A testing claim without evidence files is none');
  });
  it.each([null, '已有标题'])(
    'Reporter distinguishes an actual title (%s) from the first-message fallback',
    (title) => {
      const { db, subject } = fixture();
      const session = { ...subject, title };
      expect(reporterText(db, session, '{{hasSessionTitle}}|{{sessionTitle}}')).toBe(`${title === null ? 'false' : 'true'}|${title ?? 'work'}`);
      const prompt = reporterText(db, session);
      expect(prompt).toContain(`Has a saved session title: ${title === null ? 'false' : 'true'}`);
      expect(prompt).toContain('If false, include --session-title');
      expect(prompt).toContain('at most 80 characters');
      expect(prompt).toContain('If true, omit --session-title');
    },
  );
  it('restricts development and review-report flags to the relevant source', () => {
    const { db, subject } = fixture();
    const reportUsage = (source: SessionRow['source']) => reporterText(db, { ...subject, source }, '{{reportUsage}}');
    expect(reportUsage('start')).toContain('--development');
    expect(reportUsage('review')).not.toContain('--development');
    expect(reportUsage('review')).toContain('--review-report');
    expect(reportUsage('verification')).not.toContain('--review-report');
  });
  it.each(['start', 'execute', 'manual', 'review', 'verification'] as const)(
    '%s Reporter usage supports explicit file names',
    (source) => {
      const { db, subject } = fixture();
      expect(reporterText(db, { ...subject, source }, '{{reportUsage}}')).toContain('[--name <path>=<name>]...');
    },
  );
  it('verification judges behavior, separates operational steps, and lists human checks', () => {
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('last replies, summary, screenshots, logs and reports');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('matches the final code');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('including tests run on it');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('which checks reuse the work session');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('user-visible behavior');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('operational steps');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('needs_user');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('source');
    expect(VERIFICATION_PROMPT_DEFAULT).not.toMatch(/vibench verification|Upload it/);
    expect(REVIEW_PROMPT_DEFAULT).not.toContain('review submit');
  });
  it('numbers a rework by the sessions the rework template made in the issue, plus the one made now', () => {
    const { db } = fixture();
    expect(templateFacts(db, 'i').reworkNumber).toBe(1);
    for (const id of ['w1', 'w2', 'blank', 'old']) addSession(db, id, 'manual');
    db.update(sessions).set({ templateId: 'rework' }).where(inArray(sessions.id, ['w1', 'w2'])).run();
    db.update(sessions).set({ templateId: 'blank' }).where(eq(sessions.id, 'blank')).run();
    // old: a session the user added before templates were kept (API 74): nothing says it was a rework.
    expect(templateFacts(db, 'i').reworkNumber).toBe(3);
  });
  it('uses the latest verification conclusion when there is no report file', () => {
    const { db } = fixture();
    db.insert(submissions)
      .values({
        id: 'a',
        issueId: 'i',
        sessionId: 's',
        number: 1,
        kind: 'verification',
        verdict: 'needs_user',
        conclusion: '请用真机检查',
        createdAt: T,
      })
      .run();
    expect(templateFacts(db, 'i').lastVerificationReport).toBe('请用真机检查');
  });
  it('reads report texts from the submitted files, and counts verifications and Code Reviews as numbers', () => {
    const { db, subject } = fixture();
    const cli = () => '/bin/vibench';
    expect(verificationInput(db, '', 'i', subject, cli)).toMatchObject({ number: 1, reviewReport: null });
    expect(reviewInput(db, '', 'i', subject, cli)).toMatchObject({ number: 1 });
    const report = (id: string, text: string) =>
      db.insert(files).values({ id, issueId: 'i', name: `${id}.md`, mime: 'text/markdown', size: Buffer.byteLength(text), sha256: 'hash', bytes: Buffer.from(text), createdAt: T }).run();
    report('fil_accept', '  # 验证报告\n');
    report('fil_review', '# 审查\n');
    db.insert(submissions).values([
      { id: 'sub_a', issueId: 'i', sessionId: 's', number: 1, kind: 'verification', verdict: 'pass', conclusion: '通过', createdAt: T },
      { id: 'sub_r', issueId: 'i', sessionId: 's', number: 1, kind: 'review', conclusion: '看过了', createdAt: T },
    ]).run();
    db.insert(submissionFiles).values([
      { submissionId: 'sub_a', fileId: 'fil_accept', role: 'report', position: 0 },
      { submissionId: 'sub_r', fileId: 'fil_review', role: 'report', position: 0 },
    ]).run();
    expect(templateFacts(db, 'i').lastVerificationReport).toBe('  # 验证报告\n');
    db.update(sessions).set({ source: 'review' }).where(eq(sessions.id, 's')).run();
    const requester = db.select().from(sessions).where(eq(sessions.id, 's')).get()!;
    expect(verificationInput(db, '', 'i', requester, cli)).toMatchObject({ number: 2, reviewReport: '# 审查\n' });
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('verification #{{verificationNumber}}');
    expect(REVIEW_PROMPT_DEFAULT).toContain('#{{reviewNumber}}');
    expect(`${VERIFICATION_PROMPT_DEFAULT}${REVIEW_PROMPT_DEFAULT}`).not.toMatch(/verificationRound|reviewRound/);
  });
});


describe('初始会话与执行提示词', () => {
  it.each(['planning', 'design', 'execute'] as const)('%s 必须保留原文变量', async (key) => {
    const { startTestServer } = await import('./support/harness.ts');
    const server = await startTestServer();
    const required = key === 'execute' ? 'plan' : 'issueDescription';
    const bad = await server.api.put(`/api/prompts/${key}`, { content: 'do work' });
    expect([bad.status, bad.body.error.code]).toEqual([400, 'invalid_request']);
    expect(bad.body.error.message).toBe(`提示词里必须有 {{${required}}}`);
    const content = `  {{ ${required} }}  `;
    expect((await server.api.put(`/api/prompts/${key}`, { content })).body.prompt.content).toBe(content);
  });
  it.each(['planning', 'design'] as const)('Reporter 识别 %s 用途', (purpose) => {
    const { db, subject } = fixture();
    expect(reporterText(db, { ...subject, purpose }, '{{sessionKind}}')).toBe(`${purpose} session`);
  });
});
