import { describe, expect, it } from '@vibench/test-kit';
import { dispatcherMessageSchema, parseDispatcherMessage, serverMessageSchema } from '../src/index.ts';
import { loadFixtures } from './fixtures.ts';

function fixture(name: string): any {
  return structuredClone(loadFixtures('valid').find((item) => item.name === `${name}.json`)!.message);
}

describe('herdr device snapshots (v13)', () => {
  it('reports herdr in hello only when enabled, preserving versions for Server comparison', () => {
    const hello = fixture('hello.herdr');
    expect(dispatcherMessageSchema.parse(hello)).toEqual(hello);
    delete hello.herdr;
    expect(dispatcherMessageSchema.parse(hello)).toEqual(hello);
  });

  it('carries the whole directory without sessionId or seq and preserves unknown agents and statuses', () => {
    const state = fixture('herdr.state');
    expect(state.workspaces).toHaveLength(2);
    expect(state.agents.map((agent: any) => agent.status)).toEqual(['blocked', 'working', 'future_status']);
    expect(parseDispatcherMessage(JSON.stringify(state))).toEqual(state);
    expect(serverMessageSchema.safeParse(state).success).toBe(false);
  });

  it('reports unavailable with the raw reason and detail and an empty directory', () => {
    const state = fixture('herdr.state.unavailable');
    state.status.reason = 'future_reason';
    state.status.detail = '  socket failed\n';
    expect(dispatcherMessageSchema.parse(state)).toEqual(state);
  });

  it('can carry original pane dimensions without requiring them in first-phase snapshots', () => {
    const state = fixture('herdr.state');
    expect(dispatcherMessageSchema.parse(state)).toEqual(state);
    state.agents[0].size = { cols: 120, rows: 40 };
    expect(dispatcherMessageSchema.parse(state)).toEqual(state);
  });

  it.each(['paneId', 'workspaceId', 'tabId', 'agent', 'status'])('rejects an agent missing %s', (field) => {
    const state = fixture('herdr.state');
    delete state.agents[0][field];
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
  });

  it.each(['paneId', 'workspaceId', 'tabId'])('rejects an empty %s', (field) => {
    const state = fixture('herdr.state');
    state.agents[0][field] = '';
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
  });

  it.each(['status', 'workspaces', 'tabs', 'agents'])('rejects an incomplete snapshot missing %s', (field) => {
    const state = fixture('herdr.state');
    delete state[field];
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
  });

  it('rejects an unknown connection state while tolerating new fields', () => {
    const state = fixture('herdr.state');
    state.status.state = 'future_connection';
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
    state.status.state = 'connected';
    state.future = true;
    const parsed = dispatcherMessageSchema.parse(state);
    delete state.future;
    expect(parsed).toEqual(state);
  });

  it.each(['stateChangeSeq', 'completionSeq'])('rejects a fractional %s', (field) => {
    const state = fixture('herdr.state');
    state.agents[0][field] = 1.5;
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
  });

  it.each([
    { cols: 0, rows: 40 },
    { cols: 120, rows: -1 },
    { cols: 1.5, rows: 40 },
  ])('rejects invalid dimensions %j', (size) => {
    const state = fixture('herdr.state');
    state.agents[0].size = size;
    expect(dispatcherMessageSchema.safeParse(state).success).toBe(false);
  });
});
