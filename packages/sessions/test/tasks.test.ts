import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { claude, type NativeEvent } from '../src/testing.ts';
import { eventsOf, running, sent, turn } from './support/flow.ts';
import { AUTO, DEVICE, rig, sendInput, type Rig } from './support/host.ts';
import { answer, ask, reply } from './support/requests.ts';

// The background tasks a turn leaves running (issue-on-sessions.md 问题 2「回合结束后的后台任务」, moved from the
// server's background-watch.ts): with policy.tasks, an orphan is stopped at once; the rest are waited for up to
// timeoutMs, then the Agent is told and they are stopped; the session keeps the stop until its user's next input.
// Without (the default, the Coordinator's sessions), they are only counted. Time is the rig's clock.

const MINUTE = 60_000;
const TASKS = { timeoutMs: 20 * MINUTE, message: { text: 'Your tasks ran too long.', origin: 'background_timeout' } };

async function leftRunning(r: Rig, policy: { tasks: typeof TASKS | null } = { tasks: TASKS }): Promise<string> {
  const id = await running(r, { policy });
  await turn(r, id, 'one', { background: 1 });
  return id;
}

function stopTasks(r: Rig, id: string): string[] {
  return r.runner.of('stopTask', id).map((command) => (command.payload as { taskId: string }).taskId);
}

function stoppedLines(r: Rig, id: string) {
  return r.sessions.items(id, { limit: 500 }).items.filter((item) => item.kind === 'background_stopped');
}

const system = (body: Record<string, unknown>): NativeEvent => ({
  name: 'session.message',
  payload: { message: { type: 'system', ...body } },
});

it('keeps the start time and a bounded first line for foreground, intentional and unobserved starts', async () => {
  const r = await rig();
  const id = await running(r);
  const device = r.runner.device(DEVICE);
  const startedAt = '2026-12-16T14:09:14.640Z';
  device.emitAll(
    id,
    [false, true].map((is_backgrounded, i) =>
      system({ subtype: 'task_started', task_id: String(i), is_backgrounded, description: 'fallback' }),
    ),
  );
  await r.tick(120_000);
  device.emit(
    id,
    system({
      subtype: 'background_tasks_changed',
      tasks: [
        { task_id: '0', start_time: Date.parse(startedAt), description: '测'.repeat(201) + '\nprivate heredoc' },
        { task_id: '1' },
        { task_id: '2', description: 'wait\nmore' },
        { task_id: '3', ambient: true },
      ],
    }),
  );
  await r.settle();
  expect(r.sessions.get(id)?.backgroundTaskDetails).toMatchObject([
    { taskId: '0', startedAt, description: '测'.repeat(199) + '…', timedOut: true },
    { taskId: '1', description: 'fallback', timedOut: false },
    { taskId: '2', description: 'wait', timedOut: false },
  ]);
  device.emit(id, claude.background(0));
  expect(r.sessions.get(id)?.backgroundTaskDetails).toEqual([]);
});

const movedText = (task: string) =>
  `Command running in background with ID: ${task}. Output is being written to: /tmp/tasks/${task}.output. You will be notified`;

it('keeps counts and details together across lists, turn ends, process exits and late events', async () => {
  await fc.assert(
    // -5 to -3: the result of a task's command, its start and a look at its file, listed or not.
    fc.asyncProperty(fc.array(fc.integer({ min: -5, max: 4 }), { minLength: 1, maxLength: 20 }), async (steps) => {
      const r = await rig();
      const id = await running(r);
      const device = r.runner.device(DEVICE);
      for (const [at, step] of [1, ...steps, -2].entries()) {
        const task = `task-${(at % 4) + 1}`;
        if (step === -3) await r.tick(60_000);
        else
          device.emit(
            id,
            step === -5
              ? claude.toolResult(`tu_${task}`, movedText(task))
              : step === -4
                ? system({ subtype: 'task_started', task_id: task, tool_use_id: `tu_${task}`, task_type: 'local_bash' })
                : step === -2
                  ? claude.ended('stopped')
                  : step === -1
                    ? claude.result()
                    : claude.background(step),
          );
        await r.settle();
        const state = r.sessions.get(id)!;
        expect(state.backgroundTaskDetails).toHaveLength(state.backgroundTasks);
        if (step === -2) expect(state.backgroundTaskDetails).toEqual([]);
      }
    }),
    { seed: 781216, numRuns: 12 },
  );
});

const assistantCall = (id: string, name: string, parent: string | null): NativeEvent => ({
  name: 'session.message',
  payload: {
    message: {
      type: 'assistant',
      parent_tool_use_id: parent,
      message: { model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'tool_use', id, name, input: {} }] },
    },
  },
});

/** A turn whose sub agent (its call tu_agent, done) left a Bash task running: nobody waits for that task. */
async function orphanLeft(r: Rig): Promise<string> {
  const id = await running(r, { policy: { tasks: TASKS } });
  sendInput(r, id, 'one');
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emitAll(id, [
    ...claude.taken(r.runner.inputId(id, 'one')),
    assistantCall('tu_agent', 'Agent', null),
    assistantCall('tu_bash', 'Bash', 'tu_agent'),
    system({
      subtype: 'task_started',
      task_id: 'bg-1',
      tool_use_id: 'tu_bash',
      owned_by_subagent: true,
      description: 'sleep 600\nmore',
    }),
    system({ subtype: 'background_tasks_changed', tasks: [{ task_id: 'bg-1', description: 'sleep 600\nmore' }] }),
    claude.toolResult('tu_agent', 'done'),
    claude.result({ inputs: [r.runner.inputId(id, 'one')], reply: 'ok' }),
  ]);
  await r.settle();
  return id;
}

describe('the tasks a turn left running, with policy.tasks', () => {
  it('waited for timeoutMs; then the Agent is told, the tasks are stopped, the line written, the stop kept', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    await r.tick(TASKS.timeoutMs - 1);
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)?.backgroundStop).toBeNull();
    await r.tick(1);
    expect(sent(r, id)).toEqual(['one', TASKS.message.text]);
    expect(stopTasks(r, id)).toEqual(['task-1']);
    const stop = { minutes: 20, tasks: [{ taskId: 'task-1', description: 'task 1' }] };
    expect(stoppedLines(r, id)).toMatchObject([{ kind: 'background_stopped', reason: 'timeout', ...stop }]);
    expect(r.sessions.get(id)?.backgroundStop).toMatchObject(stop);
    // Told once: the wait is over.
    await r.tick(TASKS.timeoutMs);
    expect(sent(r, id)).toEqual(['one', TASKS.message.text]);
    expect(stopTasks(r, id)).toEqual(['task-1']);
  });

  it('the message names the tasks stopped: its {tasks} becomes their lines', async () => {
    const r = await rig();
    const policy = { tasks: { ...TASKS, message: { ...TASKS.message, text: 'Stopped:\n- {tasks}\nLook.' } } };
    const id = await running(r, { policy });
    await turn(r, id, 'one', { background: 2 });
    await r.tick(TASKS.timeoutMs);
    expect(sent(r, id)).toEqual(['one', 'Stopped:\n- task 1\n- task 2\nLook.']);
  });

  it("the message is the package's own: its origin is the policy's, and it leaves the stop; the user's next input clears it", async () => {
    const r = await rig();
    const id = await leftRunning(r);
    await r.tick(TASKS.timeoutMs);
    const told = r.sessions.input(id, r.runner.inputId(id, TASKS.message.text));
    expect(told).toBeDefined();
    expect(r.sessions.get(id)?.backgroundStop).not.toBeNull();
    sendInput(r, id, 'two');
    await r.settle();
    expect(r.sessions.get(id)?.backgroundStop).toBeNull();
  });

  // B0 G3-229 (review rl-p6-rev9 S3): only its user's input clears the stop; the words the device sends by itself on an
  // automatic recovery (autoInput.resume) leave it.
  it('the words of an automatic recovery leave the stop', async () => {
    const r = await rig();
    const id = await running(r, { policy: { tasks: TASKS }, autoInput: AUTO });
    await turn(r, id, 'one', { background: 1 });
    await r.tick(TASKS.timeoutMs);
    expect(r.sessions.get(id)?.backgroundStop).not.toBeNull();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id).at(-1)).toContain(AUTO.resume.text);
    expect(r.sessions.get(id)?.backgroundStop).not.toBeNull();
  });

  it("the user's native answer to a request that came afterwards clears the stop, as a message does", async () => {
    const r = await rig();
    const id = await running(r, { policy: { tasks: TASKS }, launch: { requests: 'ask' } });
    await turn(r, id, 'one', { background: 1 });
    await r.tick(TASKS.timeoutMs);
    expect(r.sessions.get(id)?.backgroundStop).not.toBeNull();
    ask(r, id, 'req-q');
    await r.settle();
    expect(r.sessions.get(id)?.backgroundStop).not.toBeNull();
    answer(r, id, 'req-q', reply({ behavior: 'allow', updatedInput: { answers: { 'Which colour?': 'Red' } } }));
    await r.settle();
    expect(r.sessions.get(id)?.backgroundStop).toBeNull();
  });

  it('the tasks are stopped only once the message reached the Agent, so that their notices fall into its turn', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    r.runner.hold('send');
    await r.tick(TASKS.timeoutMs);
    expect(sent(r, id)).toEqual(['one', TASKS.message.text]);
    expect(stopTasks(r, id)).toEqual([]);
    r.runner.pending('send').at(-1)!.resolve();
    await r.settle();
    expect(stopTasks(r, id)).toEqual(['task-1']);
  });

  it('the tasks end within the limit: nothing is stopped', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    await r.tick(10 * MINUTE);
    r.runner.device(DEVICE).emit(id, claude.background(0));
    await r.tick(TASKS.timeoutMs);
    expect(stopTasks(r, id)).toEqual([]);
    expect(sent(r, id)).toEqual(['one']);
  });

  it('the device away: the wait does not count; it counts again, in full, once it is back', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    await r.tick(10 * MINUTE);
    r.runner.device(DEVICE).disconnect();
    await r.tick(TASKS.timeoutMs);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(TASKS.timeoutMs - MINUTE);
    expect(stopTasks(r, id)).toEqual([]);
    await r.tick(MINUTE);
    expect(stopTasks(r, id)).toEqual(['task-1']);
  });

  it('an orphan is stopped at once, its line written once; after three tries it is waited for like the rest', async () => {
    const r = await rig();
    const id = await orphanLeft(r);
    await r.tick();
    expect(stopTasks(r, id)).toEqual(['bg-1']);
    expect(stoppedLines(r, id)).toMatchObject([
      { reason: 'orphan', tasks: [{ taskId: 'bg-1', description: 'sleep 600' }] },
    ]);
    await r.tick();
    await r.tick();
    await r.tick();
    expect(stopTasks(r, id)).toEqual(['bg-1', 'bg-1', 'bg-1']);
    expect(stoppedLines(r, id)).toHaveLength(1);
    await r.tick(TASKS.timeoutMs);
    expect(stopTasks(r, id)).toHaveLength(4);
    expect(stoppedLines(r, id).map((line) => line.reason)).toEqual(['orphan', 'timeout']);
  });

  it('a task the main thread started is no orphan', async () => {
    const r = await rig();
    const id = await running(r, { policy: { tasks: TASKS } });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner
      .device(DEVICE)
      .emitAll(id, [
        ...claude.taken(r.runner.inputId(id, 'one')),
        assistantCall('tu_bash', 'Bash', null),
        system({ subtype: 'task_started', task_id: 'bg-1', tool_use_id: 'tu_bash', owned_by_subagent: true }),
        system({ subtype: 'background_tasks_changed', tasks: [{ task_id: 'bg-1', description: 'sleep' }] }),
        claude.result({ inputs: [r.runner.inputId(id, 'one')], reply: 'ok' }),
      ]);
    await r.settle();
    await r.tick(MINUTE);
    expect(stopTasks(r, id)).toEqual([]);
  });
});

describe('without policy.tasks (the default)', () => {
  it('the tasks are only counted, never stopped', async () => {
    const r = await rig();
    const id = await leftRunning(r, { tasks: null });
    await r.tick(24 * 60 * MINUTE);
    expect(stopTasks(r, id)).toEqual([]);
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)?.backgroundTasks).toBe(1);
  });
});

describe('after the review rl-p6-rev2', () => {
  it('B4: a plan no process waits on (the Reporter’s) does not hold the wait (I32)', async () => {
    const r = await rig();
    const id = await running(r, { launch: { requests: 'decline' }, policy: { tasks: TASKS } });
    r.db.transaction((tx) =>
      r.sessions.addRequest(tx, id, {
        requestId: 'rep-plan-1',
        request: { kind: 'plan', native: false, plan: { plan: '# Plan' } } as never,
      }),
    );
    await r.settle();
    await turn(r, id, 'one', { background: 1 });
    await r.tick(TASKS.timeoutMs);
    expect(stopTasks(r, id)).toEqual(['task-1']);
  });

  it('B5: stopped by its user right at the limit: nothing told, nothing stopped, the session does not come back', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.tick(TASKS.timeoutMs);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    await r.tick();
    expect(sent(r, id)).toEqual(['one']);
    expect(stopTasks(r, id)).toEqual([]);
    expect(r.runner.of('start', id)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped' });
  });

  it('B6: the message not out when Claude is paused: it goes with the process, afterHalt wait still holds', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: { afterHalt: 'wait', tasks: TASKS } });
    await turn(r, id, 'one', { background: 1 });
    r.runner.next('send', { ok: false, error: { code: 'claude_halted', message: 'halted' } });
    await r.tick(TASKS.timeoutMs);
    r.runner.device(DEVICE).halt();
    await r.settle();
    expect(r.sessions.get(id)?.recovering).toBe(false);
    r.runner.device(DEVICE).unhalt();
    await r.tick();
    expect(r.runner.of('start', id)).toHaveLength(1);
    expect(r.sessions.get(id)?.lastEnd).toMatchObject({ queued: [], failed: [] });
  });

  it('B6: the message not out when its user stops the session: it fails quietly, never listed', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    r.runner.next('send', { ok: false, error: { code: 'claude_halted', message: 'halted' } });
    await r.tick(TASKS.timeoutMs);
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(r.sessions.get(id)?.lastEnd).toMatchObject({ queued: [], failed: [] });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
  });

  it('S5: policy.tasks taken away: the wait begun is over with it', async () => {
    const r = await rig();
    const id = await leftRunning(r);
    await r.tick(10 * MINUTE);
    r.db.transaction((tx) => r.sessions.configure(tx, id, { tasks: null }));
    const row = r.client.prepare('SELECT background_wait_since AS since FROM as_sessions WHERE id = ?').get(id) as {
      since: string | null;
    };
    expect(row.since).toBeNull();
  });
});
