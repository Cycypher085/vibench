import { describe, expect, it } from 'vitest';
import type { AgentEntry } from '../src/lib/api/types.ts';
import { missing } from '../src/lib/coordinator-models.ts';
import { agentDirectory } from '../src/storybook/fixtures.ts';

const sonnet = { agent: 'claude', model: 'claude-sonnet-5-5', effort: null } as const;

describe('against the device', () => {
  const directory = agentDirectory();
  const claude = (change: Partial<NonNullable<AgentEntry['inspection']>>): AgentEntry[] =>
    directory.map((entry) =>
      entry.agent === 'claude' ? { ...entry, inspection: { ...entry.inspection!, ...change } } : entry,
    );

  it('marks a Model or an Effort the device has not, and nothing it does not know', () => {
    expect(missing(sonnet, directory)).toBe(false);
    expect(missing({ ...sonnet, effort: 'high' }, directory)).toBe(false);
    expect(missing({ ...sonnet, model: 'claude-gone' }, directory)).toBe(true);
    expect(missing({ ...sonnet, effort: 'max' }, directory)).toBe(true);
    expect(missing(sonnet, claude({ installed: false, models: [] }))).toBe(true);
    // Not read yet, never answered, not logged in: unknown is not gone.
    expect(missing(sonnet, undefined)).toBe(false);
    expect(missing(sonnet, [])).toBe(false);
    expect(missing(sonnet, claude({ authenticated: false, models: [] }))).toBe(false);
    expect(missing(sonnet, claude({ models: [], error: { code: 'internal_error', message: 'x' } }))).toBe(false);
  });
});
