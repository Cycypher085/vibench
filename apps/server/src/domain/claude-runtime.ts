import type { ClaudeRuntimeSettings } from '@vibench/http';
import type { AgentId, ClaudeRuntime } from '@vibench/protocol';
import { eq } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { claudeRuntimeSettings } from '../db/schema.ts';

// How Vibench's Claude sessions run (Claude 运行方式, kb/docs/server-api.md): the built-in default,
// the account's own (claude_runtime_settings), an issue's override (issue_runs.claudeRuntimeOverride),
// and the full snapshot a new Claude session keeps (sessions.claudeRuntime) and is started and
// resumed with. The dispatcher only translates the snapshot it gets in session.start.

/**
 * An issue's changes to the account's runtime: only items that differed from it when the issue was
 * saved. manualOnlySkills is only ever [] (hide none): the list is edited on the account alone.
 */
export type ClaudeRuntimeOverride = Partial<Omit<ClaudeRuntime, 'manualOnlySkills'>> & { manualOnlySkills?: [] };

/**
 * PRD 1: as lean as the user's own terminal (dotfiles kb/notes/2026-11-03-claude-code-lean-settings-plan.md,
 * 4.1 for the list). The only copy: the web reads it from GET /api/claude-runtime-settings.
 */
export const BUILT_IN_CLAUDE_RUNTIME: Readonly<ClaudeRuntime> = Object.freeze({
  artifact: 'off',
  claudeAiSkills: false,
  claudeAiPlugins: false,
  gitInstructions: false,
  manualOnlySkills: Object.freeze([
    'code-review',
    'simplify',
    'security-review',
    'init',
    'fewer-permission-prompts',
    'loop',
    'schedule',
    'keybindings-help',
    'run',
    'plugin-authoring',
    'herdr',
    'herdr-coordinator',
  ]) as string[],
});

/** A design session carries the design skills with Claude and the issue's switch on (withDesignSkills). Codex has none. */
export function designSkillsOn(agent: AgentId, designSkills: boolean): boolean {
  return agent === 'claude' && designSkills;
}

export function withDesignSkills(runtime: ClaudeRuntime | null): ClaudeRuntime | null {
  return runtime ? { ...runtime, artifact: runtime.artifact === 'on' ? 'on' : 'design_skills' } : null;
}

function copy(runtime: Readonly<ClaudeRuntime>): ClaudeRuntime {
  return { ...runtime, manualOnlySkills: [...runtime.manualOnlySkills] };
}

/** The account's runtime on the Agents page, one row per user; no row is the built-in default. */
export class ClaudeRuntimeSettingsService {
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date) {
    this.db = db;
    this.now = now;
  }

  get(userId: string): ClaudeRuntimeSettings {
    const row = this.db.select().from(claudeRuntimeSettings).where(eq(claudeRuntimeSettings.userId, userId)).get();
    return {
      settings: row ? row.settings : copy(BUILT_IN_CLAUDE_RUNTIME),
      builtIn: copy(BUILT_IN_CLAUDE_RUNTIME),
      customized: row !== undefined,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  /** Saved as given, all five items; null drops the user's own, back to the built-in default. */
  save(userId: string, settings: ClaudeRuntime | null): ClaudeRuntimeSettings {
    if (settings === null) {
      this.db.delete(claudeRuntimeSettings).where(eq(claudeRuntimeSettings.userId, userId)).run();
    } else {
      const values = { settings, updatedAt: this.now().toISOString() };
      this.db
        .insert(claudeRuntimeSettings)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: claudeRuntimeSettings.userId, set: values })
        .run();
    }
    return this.get(userId);
  }
}

/** What userId's new Claude sessions run with before an issue's override. */
export function accountClaudeRuntime(tx: Tx, userId: string): ClaudeRuntime {
  const row = tx
    .select({ settings: claudeRuntimeSettings.settings })
    .from(claudeRuntimeSettings)
    .where(eq(claudeRuntimeSettings.userId, userId))
    .get();
  return row ? row.settings : copy(BUILT_IN_CLAUDE_RUNTIME);
}

/** The account's runtime with the issue's items over it; an overridden list of [] hides no skill. */
function resolveClaudeRuntime(account: ClaudeRuntime, override: ClaudeRuntimeOverride | null): ClaudeRuntime {
  return { ...account, ...override, manualOnlySkills: [...(override?.manualOnlySkills ?? account.manualOnlySkills)] };
}

/**
 * An override as it is saved (PRD 3, 只记差异): items equal to the account's runtime now are dropped,
 * so that they follow the account when it changes later. null when nothing is left.
 */
export function diffOverride(
  account: ClaudeRuntime,
  override: ClaudeRuntimeOverride | null,
): ClaudeRuntimeOverride | null {
  if (override === null) return null;
  const kept = Object.entries(override).filter(([key, value]) =>
    key === 'manualOnlySkills' ? account.manualOnlySkills.length > 0 : value !== account[key as keyof ClaudeRuntime],
  );
  return kept.length ? (Object.fromEntries(kept) as ClaudeRuntimeOverride) : null;
}

/**
 * The snapshot a new session of the issue keeps, resolved from userId's runtime and the issue's
 * override as they are now. null for any agent but Claude: Codex sessions have none.
 */
export function newSessionClaudeRuntime(
  tx: Tx,
  userId: string,
  override: ClaudeRuntimeOverride | null,
  agent: AgentId,
): ClaudeRuntime | null {
  return agent === 'claude' ? resolveClaudeRuntime(accountClaudeRuntime(tx, userId), override) : null;
}
