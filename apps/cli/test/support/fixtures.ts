// What the fake server answers with. Typed with the HTTP contract, so a change to agent.ts that
// the command line does not follow fails the typecheck here.
import { createHash } from 'node:crypto';
import type {
  AgentActivity,
  AgentComment,
  AgentArtifact,
  AgentIssue,
  AgentIssueTree,
  AgentMessage,
  AgentPlan,
  AgentSessionDetail,
  AgentSessionSummary,
  AgentSubmission,
  AgentTreeType,
  AgentTurn,
} from '@vibench/http';
import type { LegacyRecord } from '../../src/legacy.ts';

export const CREDENTIAL = { session: 'ses_current', auth: 'credential-of-ses_current' };

export const worktreeIssue: AgentIssue = {
  id: 'iss_01',
  number: 1,
  dependsOn: [],
  title: 'Rewrite the login page',
  description: '  Keep the old URL.\n\nUse the new form component.  \n',
  extraRequirements: '- Login works on mobile\n- Errors are shown inline',
  status: 'running',
  workspace: 'worktree',
  worktree: { branch: 'vibench/iss_01', target: 'master', path: '/Users/me/.vibench/worktrees/app/iss_01' },
};

export const mainIssue: AgentIssue = {
  id: 'iss_02',
  number: 2,
  dependsOn: [],
  title: 'Fix the typo',
  description: 'The footer says "Copyrigth".',
  extraRequirements: null,
  status: 'draft',
  workspace: 'main',
  worktree: null,
};

/** Its attachments as delivered to the session's device; the log could not be written there. */
export const attachmentIssue: AgentIssue = {
  ...mainIssue,
  id: 'iss_03',
  description: 'Match ![[design.png]] and see ![[server.log]].',
  attachments: [
    {
      name: 'design.png',
      mime: 'image/png',
      size: 48213,
      path: '/Users/me/.vibench/attachments/iss_03/ii_1/design.png',
      error: null,
    },
    { name: 'server.log', mime: 'text/plain', size: 912, path: null, error: 'ENOSPC: no space left on device' },
  ],
};

export const sessions: AgentSessionSummary[] = [
  {
    index: 1,
    id: 'ses_planning',
    name: 'planning',
    title: 'Plan the login rewrite',
    status: 'ended',
    summaryFirstSentence: 'Planned the login rewrite in three steps.',
    transcriptPath: '/Users/me/.claude/projects/app/aaa.jsonl',
    main: false,
    current: false,
  },
  {
    index: 2,
    id: 'ses_current',
    name: 'execution',
    title: 'Implement the plan',
    status: 'running',
    summaryFirstSentence: null,
    transcriptPath: '/Users/me/.claude/projects/app/bbb.jsonl',
    main: false,
    current: true,
  },
  {
    index: 3,
    id: 'ses_review',
    name: 'review',
    title: 'review the diff',
    status: 'starting',
    summaryFirstSentence: null,
    transcriptPath: null,
    main: true,
    current: false,
  },
];

export const sessionOne: AgentSessionDetail = {
  ...sessions[0]!,
  prompt: '  Plan the login rewrite.\nKeep the old URL.  ',
  summary: {
    status: 'found',
    path: 'kb/sessions/2026-10-24-login.md',
    text: '---\ncreated: 2026-10-24\n---\n\n# Login rewrite\n\nPlanned the login rewrite in three steps.\n',
    truncated: false,
    readAt: '2026-10-24T03:00:00.000Z',
    error: null,
    firstSentence: 'Login rewrite',
  },
  turns: 2,
  lastTurn: {
    index: 2,
    message: { kind: 'user_message', text: 'Plan it again, in smaller steps.\n', at: '2026-10-24T01:40:00.000Z' },
    reply: { text: 'Here is the second plan.\n\nStep 1: form', at: '2026-10-24T01:50:00.000Z' },
  },
  cwd: '/Users/me/.vibench/worktrees/app/iss_01',
  createdAt: '2026-10-24T01:00:00.000Z',
  startedAt: '2026-10-24T01:00:04.000Z',
  endedAt: '2026-10-24T02:00:00.000Z',
};

export const sessionTwo: AgentSessionDetail = {
  ...sessions[1]!,
  prompt: 'Implement the following plan:\n\n# Login rewrite',
  turns: 3,
  lastTurn: {
    index: 3,
    message: { kind: 'user_message', text: '  why this order?  ', at: '2026-10-24T02:11:00.000Z' },
    reply: null,
  },
  summary: null,
  cwd: '/Users/me/.vibench/worktrees/app/iss_01',
  createdAt: '2026-10-24T02:00:00.000Z',
  startedAt: null,
  endedAt: null,
};

export const messages: AgentMessage[] = [
  { kind: 'user_message', text: 'Continue.', origin: 'auto_resume', at: '2026-10-24T02:10:00.000Z' },
  { kind: 'assistant_text', text: 'Reading the form.\n\nThen the tests.', at: '2026-10-24T02:10:02.000Z' },
  { kind: 'tool_call', name: 'Read', summary: 'src/login/Form.tsx', at: '2026-10-24T02:10:03.000Z' },
  { kind: 'user_message', text: '  why this order?  ', at: '2026-10-24T02:11:00.000Z' },
];

/** The whole conversation of session 2: three turns, the last without a reply; the first with six tool calls. */
export const turns: AgentTurn[] = [
  {
    index: 1,
    messages: [
      { kind: 'user_message', text: 'Implement the following plan:\n\n# Login rewrite', origin: 'execute', at: '2026-10-24T02:00:05.000Z' },
      { kind: 'assistant_text', text: 'Starting with the form.', at: '2026-10-24T02:00:10.000Z' },
      { kind: 'tool_call', name: 'Read', summary: 'src/login/Form.tsx', at: '2026-10-24T02:00:11.000Z' },
      { kind: 'tool_call', name: 'Edit', summary: 'src/login/Form.tsx', at: '2026-10-24T02:00:12.000Z' },
      { kind: 'tool_call', name: 'Bash', summary: 'pnpm test', at: '2026-10-24T02:00:13.000Z' },
      { kind: 'tool_call', name: 'Bash', summary: 'pnpm typecheck', at: '2026-10-24T02:00:14.000Z' },
      { kind: 'tool_call', name: 'Read', summary: 'src/login/api.ts', at: '2026-10-24T02:00:15.000Z' },
      { kind: 'tool_call', name: 'Bash', summary: '', at: '2026-10-24T02:00:16.000Z' },
      { kind: 'assistant_text', text: 'The form is done.\n\nTests pass.', at: '2026-10-24T02:00:20.000Z' },
    ],
  },
  { index: 2, messages: messages.slice(0, 3) },
  { index: 3, messages: messages.slice(3) },
];

const planVersions: AgentPlan['versions'] = [
  {
    version: 1,
    sha256: createHash('sha256').update('# Login rewrite\n\nStep 1: form\nStep 2: drop the old URL\n').digest('hex'),
    state: 'revised',
    sessionIndex: 1,
    annotations: [
      { quote: 'Step 2: drop the old URL', comment: 'Keep it.' },
      { quote: 'Step 3: tests\nlast', comment: '' },
    ],
    comment: 'Smaller steps, please.',
    decision: 'revise',
    decidedAt: '2026-10-24T01:30:00.000Z',
    createdAt: '2026-10-24T01:20:00.000Z',
  },
  {
    version: 2,
    sha256: createHash('sha256').update('# Login rewrite\n\nStep 1: form\nStep 2: keep the old URL').digest('hex'),
    state: 'executed',
    sessionIndex: 1,
    annotations: [],
    comment: null,
    decision: 'execute',
    decidedAt: '2026-10-24T01:59:00.000Z',
    createdAt: '2026-10-24T01:50:00.000Z',
  },
];

export const planOne: AgentPlan = {
  version: 1,
  content: '# Login rewrite\n\nStep 1: form\nStep 2: drop the old URL\n',
  downloadPath: '/Users/me/.vibench/issues/iss_01/plan.md',
  versions: planVersions,
};

export const planTwo: AgentPlan = {
  version: 2,
  content: '# Login rewrite\n\nStep 1: form\nStep 2: keep the old URL',
  downloadPath: '/Users/me/.vibench/issues/iss_01/plan.md',
  versions: planVersions,
};


export const submission: AgentSubmission = {
  kind: 'verification', number: 2, latest: true, verdict: 'needs_user', conclusion: ' check phone ',
  confirmItems: ['look at phone'], sessionIndex: 2, sessionName: 'merge', sessionSource: 'merge',
  submittedAt: '2026-11-09T00:00:00Z', invalidatedAt: null,
  report: { name: 'report.md', mime: 'text/markdown', size: 20, path: '/copies/report.md', unavailable: null, content: '  # Report\n\noriginal text  ' },
  files: [{ name: 'screen.png', mime: 'image/png', size: 100, path: null, unavailable: 'only on another device' }],
  submissions: [1, 2].map(number => ({ number, verdict: 'needs_user', sessionIndex: 2, submittedAt: '2026-11-09T00:00:00Z', invalidatedAt: number === 1 ? '2026-11-09T01:00:00Z' : null, conclusion: ' check phone ' })),
};
/** An old verification, from before Reporter: it has its verification plan. */
export const plannedSubmission: AgentSubmission = {
  ...submission,
  verificationPlan: { name: 'verification-list.md', mime: 'text/markdown', size: 30, path: '/copies/verification-list.md', unavailable: null },
};
/**
 * Every material of the issue, expanded (GET /agent/v1/tree?full=1): an attachment, two versions of the
 * plan, two submissions that both have a b.txt, a version no submission brought, an old verification with
 * its verification plan, one without a report and an invalidated one, and a Code Review.
 */
function version(name: string, number: number) {
  return { name, artifact: { name, version: number } };
}
const tree: AgentIssueTree = {
  number: 1,
  full: true,
  type: null,
  attachments: ['mobile.png'],
  plan: [{ version: 1, state: 'revised' }, { version: 2, state: 'pending' }],
  artifacts: {
    submissions: [
      { number: 1, title: 'results', files: { count: 2, listed: [version('a b.txt', 1), version('notes.md', 1)] } },
      // Names a submission may bring that read like an option or a command: read with --.
      { number: 2, title: '第二轮', files: { count: 4, listed: [version('a b.txt', 2), version('-draft.md', 1), version('upload', 1), version('--full', 1)] } },
    ],
    // verification-list.md: a file of an artifact a migration renamed afterwards.
    unsubmitted: { count: 2, listed: [version('old.png', 1), { name: 'verification-list.md', artifact: { name: 'verification-list（自建）.md', version: 1 } }] },
  },
  verifications: [
    { number: 1, verdict: 'fail', invalidated: false, report: { count: 1, listed: ['verification-report.md'] }, verificationPlan: { count: 1, listed: ['verification-list.md'] }, evidence: { count: 2, listed: ['1.png', '2.png'] } },
    { number: 2, verdict: 'needs_user', invalidated: false, report: { count: 0, listed: [] }, verificationPlan: { count: 0, listed: [] }, evidence: { count: 1, listed: ['phone.png'] } },
    { number: 3, verdict: 'pass', invalidated: true, report: { count: 1, listed: ['verification-report.md'] }, verificationPlan: { count: 0, listed: [] }, evidence: { count: 0, listed: [] } },
  ],
  reviews: [{ number: 1, verdict: null, invalidated: false, report: { count: 1, listed: ['review-report.md'] }, verificationPlan: { count: 0, listed: [] }, evidence: { count: 0, listed: [] } }],
};
/** The tree as the server answers a query: one kind or all, files listed only when full. */
export function treeOf(number: number, full: boolean, type: AgentTreeType | null, empty = false): AgentIssueTree {
  const fold = <Entry>(files: { count: number; listed: Entry[] | null }) => ({ count: files.count, listed: full ? files.listed : null });
  const check = ({ report, verificationPlan, evidence, ...rest }: NonNullable<AgentIssueTree['reviews']>[number]) =>
    ({ ...rest, report: fold(report), verificationPlan: fold(verificationPlan), evidence: fold(evidence) });
  const asked = (kind: AgentTreeType) => type === null || type === kind;
  const { artifacts } = tree;
  return {
    number,
    full,
    type,
    attachments: asked('attachment') ? (empty ? [] : tree.attachments) : null,
    plan: asked('plan') ? (empty ? [] : tree.plan) : null,
    artifacts: asked('artifact')
      ? empty
        ? { submissions: [], unsubmitted: fold({ count: 0, listed: [] }) }
        : { submissions: artifacts!.submissions.map((each) => ({ ...each, files: fold(each.files) })), unsubmitted: fold(artifacts!.unsubmitted) }
      : null,
    verifications: asked('verification') ? (empty ? [] : tree.verifications!.map(check)) : null,
    reviews: asked('review') ? (empty ? [] : tree.reviews!.map(check)) : null,
  };
}
/** A verification or Code Review as a server before submissions answers it (GET /agent/v1/records/:kind). */
export function legacyRecord({ number, submissions, ...rest }: AgentSubmission): LegacyRecord {
  return { ...rest, kind: rest.kind === 'verification' ? 'acceptance' : rest.kind, round: number, batches: submissions.map(({ number: round, ...entry }) => ({ round, ...entry })) };
}
export const artifact: AgentArtifact = {
  name: 'a b.txt', version: 2,
  versions: [1, 2].map(version => ({ version, submissionTitle: 'results', sessionIndex: 2, createdAt: '2026-11-09T00:00:00Z' })),
  file: { name: 'a b.txt', mime: 'text/plain', size: 12, path: '/copies/v2/a b.txt', unavailable: null },
};
/** The same artifact as a server before submissions answers it: the title is batchTitle. */
export const legacyArtifact = {
  ...artifact,
  versions: artifact.versions.map(({ submissionTitle, ...version }) => ({ ...version, batchTitle: submissionTitle })),
};
export const activity: AgentActivity[] = [
  { at: '2026-11-09T00:00:00Z', kind: 'accepted', sessionIndex: 2, data: { stage: 'to_merge', nested: { unchanged: true } } },
];

export const comments: AgentComment[] = [
  { at: '2026-11-09T00:00:00Z', text: '  keep the blanks\nsecond line\n', author: { type: 'user' }, action: 'cancelled' },
  { at: '2026-11-09T01:00:00Z', text: 'no trailing newline', author: { type: 'agent', issueNumber: 12, sessionName: '执行', sessionIndex: 3 } },
  { at: '2026-11-09T02:00:00Z', text: 'deleted session', author: { type: 'agent', issueNumber: 12, sessionName: '执行', sessionIndex: null } },
];
