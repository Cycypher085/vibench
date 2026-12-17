import type { FollowUpAgentSettings, AgentDefaultKind, ClaudeProvider } from '@vibench/http';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { followUpAgentSettings } from '../db/schema.ts';

/** Missing rows inherit the issue execution configuration when a follow-up starts. */
export class FollowUpAgentSettingsService {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  get(userId: string): FollowUpAgentSettings {
    const settings: FollowUpAgentSettings = { execute: null, review: null, verification: null, merge: null };
    for (const row of this.db
      .select()
      .from(followUpAgentSettings)
      .where(eq(followUpAgentSettings.userId, userId))
      .all()) {
      settings[row.kind] = {
        agent: row.agent,
        model: row.model,
        effort: row.effort,
        provider: row.agent === 'claude' ? (row.provider ?? 'subscription') : null,
      };
    }
    return settings;
  }

  save(
    userId: string,
    input: {
      kind: AgentDefaultKind;
      selection: {
        agent: 'claude' | 'codex' | 'agy';
        provider?: ClaudeProvider | null;
        model: string;
        effort?: string | null;
      } | null;
    },
  ): FollowUpAgentSettings {
    if (input.selection === null) {
      this.db.delete(followUpAgentSettings).where(and(eq(followUpAgentSettings.userId, userId), eq(followUpAgentSettings.kind, input.kind))).run();
    } else {
      const values = {
        ...input.selection,
        effort: input.selection.effort ?? null,
        provider: input.selection.agent === 'claude' ? (input.selection.provider ?? 'subscription') : null,
      };
      this.db
        .insert(followUpAgentSettings)
        .values({ userId, kind: input.kind, ...values })
        .onConflictDoUpdate({ target: [followUpAgentSettings.userId, followUpAgentSettings.kind], set: values })
        .run();
    }
    return this.get(userId);
  }
}
