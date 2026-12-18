import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AgentAttachment, AgentComment, AgentReportResult, AgentTreeType, IssueCreator } from '@vibench/http';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Config } from '../config.ts';
import { countWrite } from './usage.ts';
import type { Db } from '../db/client.ts';
import { STORED_FILE_BYTES } from '../domain/files.ts';
import { MAX_SUBMITTED_FILES, type SubmittedFile } from '../domain/issue-sessions/submissions.ts';
import type { ReportInput } from '../domain/issue-sessions/reports.ts';
import { authenticateAgentSession, clientAuthor, codingAuthor } from '../domain/agent-access.ts';
import { agentSubmission, agentArtifacts, agentArtifact, agentActivity, agentComments, agentIssueId, agentIssues, agentIssue, agentMessages, agentPlan, agentSession, agentSessions, agentTranscript } from '../domain/issue-views/agent-api.ts';
import type { CliClientService } from '../auth/cli-clients.ts';
import { clientNotAllowed, requireDirectCli } from './cli-access.ts';
import { requireIssue, requireProject } from '../domain/queries.ts';
import type { AgentScope } from '../domain/issue-views/agent-api.ts';
import { type TreeQuery, issueTree } from '../domain/issue-materials.ts';
import type { SessionRow } from '../domain/views.ts';
import { AppError, invalidRequest } from '../errors.ts';
import { BODY_LIMITS, readBodyText } from './body.ts';
import { cliVersion } from './cli-download.ts';

// /agent/v1, the API of the `vibench` command line (kb/docs/server-api.md, "Agent 命令行"): it reads
// the project's issues, stages reports from the current Reporter, and takes comments from coding
// sessions and approved command-line clients. Clients select their project with each request.
// Every answer, including errors, names the CLI version the server distributes.

type AgentEnv = { Variables: { session: SessionRow; scope: AgentScope; author?: IssueCreator } };

/** What the command line changes, done by the sessions (SessionService). */
export interface AgentCommands {
  /** The issue's attachments on the session's device, put there now if they are not. */
  issueAttachments(deviceId: string | null, issueId: string): Promise<AgentAttachment[]>;
  /** One file of the issue on the session's device (attachment-delivery.ts). */
  deliverFile(deviceId: string | null, issueId: string, fileId: string): Promise<string>;
  checkReport(reporterId: string): void;
  report(reporterId: string, input: ReportInput): AgentReportResult | Promise<AgentReportResult>;
  /** A comment from a coding session or approved client, with its author at write time. */
  comment(author: IssueCreator, issueId: string, text: string): AgentComment;
}

/** The most messages one request gives. */
const MAX_MESSAGES = 200;
/** What the multipart framing of a submission adds to its files at most: part headers and names. */
const FRAMING_BYTES = 1024 * 1024;

type ClientAccess = { cliClients: CliClientService; localDeviceId: () => string | null };

export function agentRoutes(config: Config, db: Db, commands: AgentCommands, access?: ClientAccess): Hono<AgentEnv> {
  const app = new Hono<AgentEnv>();

  app.use('*', async (c, next) => {
    const version = cliVersion(config);
    if (version !== undefined) c.header('X-Vibench-Cli-Version', version);
    const sessionId = c.req.header('X-Vibench-Session');
    const bearer = c.req.header('Authorization');
    if (sessionId === undefined && access && bearer?.startsWith('Bearer ')) {
      requireDirectCli(c);
      const { client } = access.cliClients.authenticate(bearer.slice(7));
      if (c.req.method !== 'GET') {
        const comment = c.req.method === 'POST' && /^\/agent\/v1\/issues\/[^/]+\/comments$/.test(c.req.path);
        if (!comment || client.permission === 'read') throw clientNotAllowed();
        c.set('author', clientAuthor(client));
      }
      const projectId = c.req.header('X-Vibench-Project');
      if (!projectId) throw invalidRequest('命令行客户端需要指定项目');
      requireProject(db, projectId);
      c.set('scope', { projectId, issueId: null, sessionId: null, deviceId: access.localDeviceId() });
    } else {
      const caller = authenticateAgentSession(db, config.agentKey, sessionId, bearer);
      if (caller.kind === 'worker') {
        throw new AppError(
          403,
          'coordinator_worker_use_issue_tools',
          '这是 Coordinator 的会话，读写 Issue 请用 Issue 工具',
        );
      }
      const { session } = caller;
      const issue = requireIssue(db, session.issueId);
      c.set('session', session);
      c.set('author', codingAuthor(session, issue));
      c.set('scope', { projectId: issue.projectId, issueId: session.issueId,
        sessionId: session.id, deviceId: session.deviceId });
    }
    await next();
    try {
      countWrite(db, c, c.get('scope').sessionId ? 'session' : 'client');
    } catch {
      // Usage is best effort, including when the database cannot accept more writes.
    }
  });

  app.get('/issues', c => c.json({ issues: agentIssues(db, c.get('scope')) }));
  for (const prefix of ['', '/issues/:number']) {
    const target = (c: Context<AgentEnv>) => prefix
      ? agentIssueId(db, c.get('scope'), issueNumber(c.req.param('number')!))
      : currentIssue(c.get('scope'));
    app.get(prefix || '/issue', async (c) => {
      const issue = agentIssue(db, target(c));
      return c.json({ issue: { ...issue, attachments: await commands.issueAttachments(c.get('scope').deviceId, issue.id) } });
    });
    app.get(`${prefix}/sessions`, (c) => c.json({ sessions: agentSessions(db, c.get('scope'), target(c)) }));
    app.get(`${prefix}/sessions/:index`, (c) =>
      c.json({ session: agentSession(db, c.get('scope'), target(c), sessionIndex(c.req.param('index'))) }),
    );
    app.get(`${prefix}/sessions/:index/messages`, (c) => c.json({
      messages: agentMessages(db, c.get('scope'), target(c), sessionIndex(c.req.param('index')), messageCount(c.req.query('last'))),
    }));
    app.get(`${prefix}/sessions/:index/transcript`, (c) => c.json({
      turns: agentTranscript(db, c.get('scope'), target(c), sessionIndex(c.req.param('index'))),
    }));
    const deliver = (deviceId: string | null, issueId: string, fileId: string) => commands.deliverFile(deviceId, issueId, fileId);
    app.get(`${prefix}/submissions/:kind`, async c => {
      const kind = c.req.param('kind');
      if (kind !== 'verification' && kind !== 'review') throw invalidRequest('提交的类型要是 verification 或 review');
      return c.json({ submission: await agentSubmission(db, c.get('scope'), target(c), kind, submissionNumber(c.req.query('number')), deliver) });
    });
    app.get(`${prefix}/artifacts`, async c => c.json({ artifacts: await agentArtifacts(db, c.get('scope'), target(c), deliver) }));
    app.get(`${prefix}/artifacts/:name`, async c => c.json({ artifact: await agentArtifact(db, c.get('scope'), target(c), c.req.param('name'), planVersion(c.req.query('version')), deliver) }));
    app.get(`${prefix}/activity`, c => c.json({ activity: agentActivity(db, target(c), activityCount(c.req.query('last'))) }));
    // `vibench tree`: the issue's materials as they are now, read as one snapshot.
    app.get(`${prefix}/tree`, (c) => {
      const query = treeQuery(c.req.queries('full'), c.req.queries('type'));
      return c.json({ tree: db.transaction(tx => issueTree(tx, target(c), query)) });
    });
    app.get(`${prefix}/plan`, (c) => c.json({ plan: agentPlan(db, c.get('scope'), target(c), planVersion(c.req.query('version'))) }));
    app.get(`${prefix}/comments`, (c) => c.json({ comments: agentComments(db, target(c)) }));
    app.post(`${prefix}/comments`, async (c) => {
      const { text } = commentSchema.parse(await readJson(c));
      const author = c.get('author');
      if (!author) throw new AppError(403, 'comment_not_allowed', '只有做事的会话能写评论，Reporter 等辅助会话不能');
      return c.json({ comment: commands.comment(author, target(c), text) });
    });
  }
  for (const path of ['/handoff', '/submissions', '/reviews', '/artifacts']) {
    app.post(path, () => { throw new AppError(410, 'command_retired', '这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果'); });
  }
  app.post('/reports', async (c, next) => {
    commands.checkReport(c.get('session').id);
    await next();
  }, bodyLimit({
    maxSize: (2 * MAX_SUBMITTED_FILES + 2) * STORED_FILE_BYTES + FRAMING_BYTES,
    onError: () => { throw new AppError(413, 'file_too_large', '小文件上传内容超过上限'); },
  }), async c => c.json(await commands.report(c.get('session').id, await readReport(c))));
  return app;
}

function currentIssue(scope: AgentScope): string {
  if (!scope.issueId) throw invalidRequest('命令行客户端需要指定 Issue 序号');
  return scope.issueId;
}

/** undefined: not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** From 1, as `vibench session <n>` takes it. */
function issueNumber(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw invalidRequest(`Issue 的序号是从 1 开始的整数：${raw}`);
  return Number(raw);
}

function sessionIndex(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) throw invalidRequest(`会话的序号是从 1 开始的整数：${raw}`);
  return Number(raw);
}

function messageCount(raw: string | undefined): number {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw) || Number(raw) > MAX_MESSAGES)
    throw invalidRequest(`last 要是 1 到 ${MAX_MESSAGES} 之间的整数：${raw ?? '没有给出'}`);
  return Number(raw);
}

function activityCount(raw: string | undefined): number {
  if (raw === undefined) return 50;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw invalidRequest('last 要是正整数');
  return Math.min(Number(raw), 200);
}

const TREE_TYPES: readonly AgentTreeType[] = ['attachment', 'plan', 'artifact', 'verification', 'review'];

/** full=1 lists each submission's files; type is one kind. Each at most once. */
function treeQuery(full: string[] | undefined, type: string[] | undefined): TreeQuery {
  if (full && (full.length > 1 || full[0] !== '1')) throw invalidRequest('full 只能是 1');
  if (type && (type.length > 1 || !TREE_TYPES.includes(type[0] as AgentTreeType)))
    throw invalidRequest(`type 要是 ${TREE_TYPES.join('、')} 之一：${type.join(',')}`);
  return { full: Boolean(full), type: (type?.[0] as AgentTreeType | undefined) ?? null };
}

/** undefined: the latest. */
function submissionNumber(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw invalidRequest(`第几次是从 1 开始的整数：${raw}`);
  return Number(raw);
}

/** undefined: the latest. */
function planVersion(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw invalidRequest(`版本号是从 1 开始的整数：${raw}`);
  return Number(raw);
}

/** Only the shape. The rules on the comment are in domain/issues/comments.ts. */
const commentSchema = z.object({ text: z.string() }).strict();

/** A JSON body, within the cap of a logged-in request; an empty one is {}. */
async function readJson(c: Context<AgentEnv>): Promise<unknown> {
  const text = await readBodyText(c.req.raw, BODY_LIMITS.authenticated);
  if (text === '') return {};
  const value = parseJson(text);
  if (value === undefined) throw invalidRequest('请求内容不是合法的 JSON');
  return value;
}

const entrySchema = z
  .object({
    path: z
      .string()
      .startsWith('/')
      .refine((p) => !p.includes('\0')),
    name: z.string(),
    size: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    modifiedAt: z.iso.datetime().nullable(),
  })
  .strict();
const reportSchema = z.object({
  development: z.enum(['done', 'unfinished', 'none']).optional(),
  verification: z.enum(['done', 'none']),
  verdict: z.enum(['pass', 'fail', 'needs_user']).optional(),
  confirmItems: z.array(z.string()).optional(),
  conclusion: z.string(),
  title: z.string().optional(),
  sessionTitle: z.string().optional(),
  summary: z.string().optional(),
  report: entrySchema.optional(),
  reviewReport: entrySchema.optional(),
  plan: entrySchema.optional(),
  evidence: z.array(entrySchema).optional(),
  artifacts: z.array(entrySchema).optional(),
}).strict();

async function readReport(c: Context<AgentEnv>): Promise<ReportInput> {
  if (!(c.req.header('Content-Type') ?? '').startsWith('multipart/form-data'))
    throw invalidRequest('请求要是 multipart/form-data');
  const body = await c.req.parseBody({ all: true }).catch(() => {
    throw invalidRequest('请求内容不是合法的 multipart/form-data');
  });
  const manifest = typeof body.manifest === 'string' ? parseJson(body.manifest) : undefined;
  const parsed = reportSchema.safeParse(manifest);
  if (!parsed.success) throw new AppError(422, 'file_manifest_mismatch', '回报清单格式不正确：字段、路径、大小、sha256、修改时间必须合法');
  const { report, reviewReport, plan, evidence = [], artifacts = [], summary, ...fields } = parsed.data;
  const entries = [...(report ? [report] : []), ...(reviewReport ? [reviewReport] : []), ...(plan ? [plan] : []), ...evidence, ...artifacts];
  const files = await readParts(body, entries.map(file => ({ ...file, bytes: null })), ['manifest', 'content']);
  let cursor = 0;
  const readReport = report ? files[cursor++] : undefined;
  const readReview = reviewReport ? files[cursor++] : undefined;
  const readPlan = plan ? files[cursor++] : undefined;
  return { ...fields, summaryPath: summary, report: readReport, reviewReport: readReview, plan: readPlan,
    evidence: files.slice(cursor, cursor + evidence.length), artifacts: files.slice(cursor + evidence.length) };
}

/** Match report file metadata to uploaded bytes by path. */
async function readParts(
  body: Record<string, unknown>,
  entries: SubmittedFile[],
  allowedFields: string[],
): Promise<SubmittedFile[]> {
  const parts = [body.content ?? []].flat();
  const mismatch = () =>
    new AppError(422, 'file_manifest_mismatch', '文件清单与 content 的路径、长度或 sha256 不一致');
  if (new Set(entries.map((f) => f.path)).size !== entries.length) throw mismatch();
  if (Object.keys(body).some((k) => !allowedFields.includes(k))) throw mismatch();
  const byPath = new Map<string, File>();
  for (const part of parts) {
    if (!(part instanceof File) || byPath.has(part.name)) throw mismatch();
    byPath.set(part.name, part);
  }
  const read = async (entry: SubmittedFile): Promise<SubmittedFile> => {
    const part = byPath.get(entry.path);
    byPath.delete(entry.path);
    if (entry.size > STORED_FILE_BYTES) {
      if (part) throw mismatch();
      return entry;
    }
    if (!part || part.size !== entry.size) throw mismatch();
    const bytes = new Uint8Array(await part.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw mismatch();
    return { ...entry, bytes };
  };
  const files = await Promise.all(entries.map(read));
  if (byPath.size) throw mismatch();
  return files;
}
