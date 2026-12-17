import { describe, expect, it } from '@vibench/test-kit';
import { scripted, seam } from './support/world.ts';

// Step 1 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the two test environments, and their restart.

describe('the seam', () => {
  it("keeps the coordinators and the device's log across a restart, with new packages on the same database", async () => {
    const w = await seam();
    const id = w.create();
    const before = { coordinators: w.coordinators, sessions: w.sessions };
    w.restart();
    expect(w.coordinators).not.toBe(before.coordinators);
    expect(w.sessions).not.toBe(before.sessions);
    expect(w.coordinator(id).status).toBe('open');
    expect(w.device.connected).toBe(true);
  });

  it('a restart closes the connection and opens the file again: nothing of the old connection stays', async () => {
    const w = await seam();
    const id = w.create();
    w.breakWrites();
    expect(() => w.say(id, 'hello')).toThrow(/crd_entries/);
    const old = w.client;
    w.restart();
    expect(old.isOpen).toBe(false);
    expect(w.client === old).toBe(false);
    expect(w.say(id, 'hello')).toBe(1);
  });

  it('can be restarted with the device left offline', async () => {
    const w = await seam();
    w.create();
    w.restart({ connect: false });
    expect(w.device.connected).toBe(false);
  });
});

describe('the scripted environment', () => {
  it('runs without a sessions package', async () => {
    const w = await scripted();
    const id = w.create();
    expect(w.host.sessions).toBeUndefined();
    expect(w.coordinator(id).routerState).toBe('idle');
  });
});
