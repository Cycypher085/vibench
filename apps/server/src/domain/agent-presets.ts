import { randomUUID } from 'node:crypto';
import type { AgentPresetState, ClaudeProvider, SaveAgentPresetInput } from '@vibench/http';
import { eq } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { agentPresets } from '../db/schema.ts';
import { AppError } from '../errors.ts';

type Preset = (typeof agentPresets.$inferSelect)['presets'][number];
type Selection = { agent: string | null; model: string | null; effort: string | null; provider?: string | null };

function providerOf(selection: Selection): ClaudeProvider | null {
  return selection.agent === 'claude' ? (selection.provider === 'api' ? 'api' : 'subscription') : null;
}

function readPresets(db: Db | Tx, userId: string): Preset[] {
  const row = db.select().from(agentPresets).where(eq(agentPresets.userId, userId)).get();
  return (row?.presets ?? []).map((p) => ({
    ...p,
    provider: providerOf(p),
    usedAt: p.usedAt ?? null,
    deletedAt: p.deletedAt ?? null,
  }));
}

function writePresets(db: Db | Tx, userId: string, presets: Preset[]): void {
  db.insert(agentPresets).values({ userId, presets })
    .onConflictDoUpdate({ target: agentPresets.userId, set: { presets } }).run();
}

function sameSelection(preset: Preset, selection: Selection): boolean {
  return (
    preset.agent === selection.agent &&
    preset.model === selection.model &&
    preset.effort === selection.effort &&
    providerOf(preset) === providerOf(selection)
  );
}

/** Stable tie-break: later insertions first, including timestamps equal to the millisecond. */
function view(presets: Preset[]): AgentPresetState {
  const visible = presets.map((preset, index) => ({ preset, index }))
    .filter(({ preset }) => preset.deletedAt === null)
    .sort((a, b) => {
      if (a.preset.usedAt !== b.preset.usedAt) {
        if (a.preset.usedAt === null) return 1;
        if (b.preset.usedAt === null) return -1;
        return a.preset.usedAt > b.preset.usedAt ? -1 : 1;
      }
      return b.index - a.index;
    })
    .map(({ preset: { deletedAt: _deletedAt, ...preset } }) => preset);
  return { presets: visible, lastUsedId: visible[0]?.usedAt ? visible[0].id : null };
}

/** Shares the issue transaction and timestamp; only exact, visible selections count. */
export function markPresetUsed(tx: Tx, userId: string, selection: Selection, at: string): void {
  if (!selection.agent || !selection.model) return;
  const presets = readPresets(tx, userId);
  const preset = presets.find(p => p.deletedAt === null && sameSelection(p, selection));
  if (!preset) return;
  preset.usedAt = at;
  writePresets(tx, userId, presets);
}

export class AgentPresets {
  private db: Db;
  private now: () => Date;
  constructor(db: Db, now: () => Date = () => new Date()) { this.db = db; this.now = now; }

  list(userId: string): AgentPresetState {
    return view(readPresets(this.db, userId));
  }

  save(userId: string, input: SaveAgentPresetInput): AgentPresetState {
    const presets = readPresets(this.db, userId);
    const existing = presets.find(p => sameSelection(p, input));
    if (existing) {
      existing.modelName = input.modelName;
      if (existing.deletedAt !== null) {
        existing.deletedAt = null;
        existing.usedAt = null;
        // Saving again is a new insertion among unused presets; restore instead keeps its place.
        presets.splice(presets.indexOf(existing), 1);
        presets.push(existing);
      }
    } else presets.push({ id: randomUUID(), ...input, provider: providerOf(input), usedAt: null, deletedAt: null });
    writePresets(this.db, userId, presets);
    return view(presets);
  }

  use(userId: string, id: string): AgentPresetState {
    return this.change(userId, id, false, preset => { preset.usedAt = this.now().toISOString(); });
  }

  remove(userId: string, id: string): AgentPresetState {
    return this.change(userId, id, false, preset => { preset.deletedAt = this.now().toISOString(); });
  }

  restore(userId: string, id: string): AgentPresetState {
    return this.change(userId, id, true, preset => { preset.deletedAt = null; });
  }

  private change(userId: string, id: string, deleted: boolean, update: (preset: Preset) => void): AgentPresetState {
    const presets = readPresets(this.db, userId);
    const preset = presets.find(p => p.id === id && (p.deletedAt !== null) === deleted);
    if (!preset) throw new AppError(404, 'not_found', 'Preset 不存在');
    update(preset);
    writePresets(this.db, userId, presets);
    return view(presets);
  }
}
