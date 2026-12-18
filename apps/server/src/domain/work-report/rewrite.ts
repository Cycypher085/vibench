import type { Coordinators } from '@vibench/coordinator';
import type { CoordinatorWorkReportLabelsInput } from '@vibench/http';
import { reportLabelsPrompt, reportLabelInputs } from '@vibench/prompts';
import type { SessionsApi, SessionsEvent } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { reportRewrites as runs } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { ulidToUUID } from 'ulid';
import { newId } from '../../ids.ts';
import type { Logger } from '../../logger.ts';
import type { AgentDirectory } from '../agent-directory.ts';
import { resolveSelection } from '../agent-selection.ts';
import type { ReporterSettingsService } from '../prompts.ts';
import { readLabels, saveLabels, sources, writeLabel } from './labels.ts';
import { parseLabels } from './parse.ts';

type Run = typeof runs.$inferSelect;
const owner = 'report-labels';
// Keep the first input recoverable from the session id without another persisted key.
function firstInput(sid: string) {
  // ULIDs and UUIDv7 share the timestamp. Set the UUID version and variant bits.
  const uuid = ulidToUUID(sid.slice(3)).toLowerCase();
  return uuid.slice(0, 14) + '7' + uuid.slice(15, 19) + '8' + uuid.slice(20);
}

export class ReportRewriter {
  private readonly unsubscribe: () => void;
  private closed = false;
  private readonly db: Db;
  private readonly coordinators: Coordinators;
  private readonly sessions: SessionsApi;
  private readonly directory: AgentDirectory;
  private readonly settings: ReporterSettingsService;
  private readonly now: () => Date;
  private readonly logger: Logger;
  constructor(
    db: Db,
    coordinators: Coordinators,
    sessions: SessionsApi,
    directory: AgentDirectory,
    settings: ReporterSettingsService,
    now: () => Date,
    logger: Logger,
  ) {
    this.db = db;
    this.coordinators = coordinators;
    this.sessions = sessions;
    this.directory = directory;
    this.settings = settings;
    this.now = now;
    this.logger = logger;
    this.unsubscribe = sessions.onEvent(owner, (event) => this.receive(event));
  }
  close() {
    this.closed = true;
    this.unsubscribe();
  }
  private report(id: string) {
    const report = this.coordinators.workReport(id);
    if (!report) throw notFound('Coordinator');
    return report;
  }
  save(id: string, input: CoordinatorWorkReportLabelsInput) {
    return this.db.transaction((tx) => saveLabels(tx, id, this.report(id), input, this.now().toISOString()));
  }
  private pending(tx: Tx, id: string) {
    const report = this.report(id);
    const { labels, rewrite } = readLabels(tx, id, report);
    const rows = sources(report);
    for (const label of labels) rows.delete(label.subject);
    return { rows, labels, rewrite };
  }
  async start(id: string, user: string) {
    const { rows, labels, rewrite } = this.pending(this.db, id);
    if (rewrite?.state === 'running') throw new AppError(409, 'rewrite_running', '正在改写公开标题');
    if (!rows.size) {
      this.db.delete(runs).where(eq(runs.coordinatorId, id)).run();
      return { labels, rewrite: null };
    }
    const { deviceId, hostTag, cwd } = this.coordinators.get(id)!;
    const sessionId = newId('as');
    const run: Run = {
      coordinatorId: id,
      sessionId,
      state: 'running',
      error: null,
      asked: 0,
      startedAt: this.now().toISOString(),
    };
    // Reserve before the first await, including time spent inspecting the device.
    this.db.insert(runs).values(run).onConflictDoUpdate({ target: runs.coordinatorId, set: run }).run();
    try {
      const { provider, ...settings } = this.settings.get(user);
      const blocked = this.sessions.deviceBlocked(deviceId, settings.agent);
      if (blocked)
        this.finish(
          this.db,
          run,
          blocked === 'device_offline' ? '设备离线，请连接后重试' : 'Claude 已暂停，请恢复后重试',
        );
      else {
        const credential = provider === 'api' ? user : undefined;
        const choice = await resolveSelection(
          this.directory,
          deviceId,
          hostTag,
          { ...settings, provider: credential ? 'api' : 'subscription' },
          false,
          true,
          credential,
        );
        if (!this.closed && this.active(this.db, sessionId)) {
          if (choice.error) this.finish(this.db, run, choice.error.message);
          else
            this.db.transaction((tx) => {
              this.sessions.open(tx, {
                id: sessionId,
                owner,
                deviceId,
                cwd,
                ...choice.selection,
                claudeCredentialUserId: credential,
                observeGit: false,
                launch: {
                  permissions: 'read',
                  claudeRuntime: {
                    artifact: 'off',
                    claudeAiSkills: false,
                    claudeAiPlugins: false,
                    gitInstructions: false,
                    manualOnlySkills: [],
                  },
                },
                policy: { afterHalt: 'wait' },
              });
              const inputs = new Map(Array.from(rows.values(), (row) => [row.id, row.source]));
              this.sessions.send(tx, sessionId, reportLabelsPrompt(inputs, false), { inputId: firstInput(sessionId) });
            });
        }
      }
    } catch (error) {
      this.logger.error('report rewrite launch failed', { sessionId, error: String(error) });
      if (!this.closed && this.active(this.db, sessionId))
        this.finish(this.db, run, '无法启动改写会话，请检查设备和登录状态');
    }
    return readLabels(this.db, id, this.report(id));
  }
  private active(tx: Tx, sid: string) {
    const run = tx.select().from(runs).where(eq(runs.sessionId, sid)).get();
    return run?.state === 'running' ? run : null;
  }
  private finish(tx: Tx, run: Run, error: string | null, partial = false) {
    const where = eq(runs.sessionId, run.sessionId);
    if (error || partial)
      tx.update(runs)
        .set({ state: partial ? 'partial' : 'failed', error })
        .where(where)
        .run();
    else tx.delete(runs).where(where).run();
    const session = this.sessions.get(run.sessionId, tx);
    if (session && session.status !== 'ended') this.sessions.stop(tx, run.sessionId);
  }
  tick(restart = false) {
    for (const run of this.db.select().from(runs).where(eq(runs.state, 'running')).all()) {
      const session = this.sessions.get(run.sessionId);
      let error: string | undefined;
      if (this.now().getTime() - Date.parse(run.startedAt) >= 300000) error = '改写超过 5 分钟，请重试';
      else if (restart && (!session || session.status === 'ended')) error = '改写会话已结束，请重试';
      else if (!restart && session && this.sessions.deviceBlocked(session.deviceId, session.agent) === 'device_offline')
        error = '设备离线，请连接后重试';
      if (error) this.db.transaction((tx) => this.finish(tx, run, error));
    }
  }
  private receive(event: SessionsEvent) {
    try {
      this.db.transaction((tx) => {
        if (!this.sessions.consume(tx, event.id)) return;
        const run = this.active(tx, event.sessionId);
        if (!run) return;
        switch (event.kind) {
          case 'turn_ended':
            if (event.outcome === 'completed') return this.accept(tx, run, event.reply);
            return this.finish(
              tx,
              run,
              event.outcome === 'usage_limit' ? '改写额度已用完' : event.error || '改写被中断，请重试',
            );
          case 'start_failed':
            return this.finish(tx, run, event.error.message || '无法启动改写会话，请检查登录状态');
          case 'waiting':
            return this.finish(tx, run, '设备离线或 Claude 已暂停，请恢复后重试');
          case 'ended':
          case 'input_failed':
          case 'input_unknown':
          case 'recovery_failed':
          case 'request':
            return this.finish(tx, run, '会话未能完成改写，请检查设备和登录状态后重试');
        }
      });
    } catch (error) {
      this.logger.error('report rewrite event failed', { error: String(error), sessionId: event.sessionId });
      this.db.transaction((tx) => {
        const run = this.active(tx, event.sessionId);
        if (this.sessions.consume(tx, event.id) && run) this.finish(tx, run, '无法保存改写结果，请重试');
      });
    }
  }
  private accept(tx: Tx, run: Run, reply: string) {
    const { coordinatorId, sessionId, asked } = run;
    const original = reportLabelInputs(this.sessions.inputText(sessionId, firstInput(sessionId), tx) ?? '');
    if (!original.size) return this.finish(tx, run, '没有找到原始标题，请重试');
    // Re-read inside the write transaction so a concurrent edit or rename always wins.
    const { rows } = this.pending(tx, coordinatorId);
    const wanted = new Map<string, string>();
    for (const { id, source } of rows.values())
      if (original.get(id) === source.replace(/[\r\n\u2028\u2029]/g, ' ')) wanted.set(id, source);
    const { labels, missing } = parseLabels(reply, [...wanted.keys()]);
    for (const [subject, { id, source }] of rows) {
      const label = labels.get(id);
      if (label)
        writeLabel(tx, coordinatorId, {
          subject,
          source,
          ...label,
          hidden: false,
          allowed: false,
          by: 'agent',
          updatedAt: this.now().toISOString(),
        });
    }
    if (!missing.length) return this.finish(tx, run, null);
    if (asked >= 2) {
      const partial = missing.length < original.size;
      return this.finish(tx, run, partial ? null : '没有收到可用的公开标题，请重试', partial);
    }
    const next = new Map(missing.map((id) => [id, wanted.get(id)!]));
    tx.update(runs)
      .set({ asked: asked + 1 })
      .where(eq(runs.sessionId, sessionId))
      .run();
    this.sessions.send(tx, sessionId, reportLabelsPrompt(next, true));
  }
}
