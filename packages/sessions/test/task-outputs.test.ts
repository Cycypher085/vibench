import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { claude, type NativeEvent } from '../src/testing.ts';
import type { BackgroundTaskDetail } from '../src/types.ts';
import { fixtureEvents, type FixtureName, loadFixture, messageOf } from './support/fixtures.ts';
import { running } from './support/flow.ts';
import { DEVICE, rig, type Rig } from './support/host.ts';

// What a background task is told apart by for whoever looks into it (kb/plans/2026-12-22-background-wait-check.md):
// its command, the file claude writes the command's output to, and when that file last grew. The first two are in
// the session's messages (claude-code-behavior.md D8); the file is looked at by the device's tick, its size and its
// time only. Time is the rig's clock.

const MINUTE = 60_000;
const DIR = '/tmp/vibench-fixture/claude-tmp/-tmp-vibench-fixture/5565ce72-8a9c-4ccb-a5ed-1bbfa9fa943b/tasks';

type Message = Record<string, unknown>;

const recorded = (name: FixtureName) =>
  fixtureEvents(loadFixture(name))
    .filter((event) => event.name === 'session.message')
    .map(messageOf) as Message[];

const event = (message: Message): NativeEvent => ({ name: 'session.message', payload: { message } });
const tasksOf = (r: Rig, id: string): BackgroundTaskDetail[] => r.sessions.get(id)!.backgroundTaskDetails;
const isList = (message: Message) => message.subtype === 'background_tasks_changed';

async function told(messages: Message[]): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = await running(r);
  r.runner.device(DEVICE).emitAll(id, messages.map(event));
  await r.settle();
  return { r, id };
}

/** The recording up to its last list that has a task: what claude said while they ran. */
function whileRunning(name: FixtureName): Message[] {
  const messages = recorded(name);
  const cleared = messages.findIndex((message) => isList(message) && !(message.tasks as unknown[]).length);
  return cleared < 0 ? messages : messages.slice(0, cleared);
}

const OUTPUTS = recorded('claude-task-outputs');
/** Of the recording: what each of its five tasks is, as the session shows them. */
const FIVE = [
  {
    taskId: 'bvg48s97b',
    taskType: 'local_bash',
    command: 'for i in $(seq 1 200); do echo "line $i"; sleep 1; done',
    outputPath: `${DIR}/bvg48s97b.output`,
    timedOut: false,
  },
  {
    taskId: 'b9qxcfxw0',
    taskType: 'local_bash',
    command: "python3 -c 'import time; time.sleep(200)'",
    outputPath: `${DIR}/b9qxcfxw0.output`,
    timedOut: false,
  },
  {
    taskId: 'b5k469txj',
    taskType: 'local_bash',
    command: "python3 -c 'import time; time.sleep(190)'",
    outputPath: `${DIR}/b5k469txj.output`,
    timedOut: true,
  },
  { taskId: 'a0703cdeaee6f5024', taskType: 'local_agent', timedOut: false },
  {
    taskId: 'bfptfkxuu',
    taskType: 'local_bash',
    command: "python3 -c 'import time; time.sleep(180)'",
    outputPath: `${DIR}/bfptfkxuu.output`,
    timedOut: false,
  },
];

const facts = ({ taskId, taskType, command, outputPath, timedOut }: BackgroundTaskDetail) =>
  Object.fromEntries(
    Object.entries({ taskId, taskType, command, outputPath, timedOut }).filter(([, value]) => value !== undefined),
  );

describe('the command and the output file, from recorded messages', () => {
  it('several tasks: sent to the background, moved there by its time limit, a sub agent and a command of that one', async () => {
    const { r, id } = await told(OUTPUTS);
    expect(tasksOf(r, id).map(facts)).toEqual(FIVE);
  });

  it('earlier versions: the path in the text alone (2.1.332), and in its own field (2.1.337)', async () => {
    for (const name of ['claude-background', 'claude-tasks'] as const) {
      const { r, id } = await told(whileRunning(name));
      const [task, ...more] = tasksOf(r, id);
      expect(more).toEqual([]);
      expect(task).toMatchObject({ taskType: 'local_bash', command: expect.stringContaining('sleep') });
      expect(task!.outputPath).toMatch(new RegExp(`^/tmp/.*/tasks/${task!.taskId}\\.output$`));
    }
  });

  it('a start that was not told: the result names the call, so nothing is missing but how it got there', async () => {
    const { r, id } = await told(OUTPUTS.filter((message) => message.subtype !== 'task_started'));
    expect(tasksOf(r, id).map(facts)).toEqual(FIVE.map((task) => ({ ...task, timedOut: false })));
  });

  it('a result that was not told: no path; a call that was not told: no command', async () => {
    const without = (type: string) => OUTPUTS.filter((message) => message.type !== type).map((message) => message);
    const noResult = await told(without('user'));
    const noCall = await told(without('assistant'));
    expect(tasksOf(noResult.r, noResult.id).map(facts)).toEqual(
      FIVE.map(({ outputPath: _path, ...task }: Record<string, unknown>) => task),
    );
    expect(tasksOf(noCall.r, noCall.id).map(facts)).toEqual(
      FIVE.map(({ command: _command, ...task }: Record<string, unknown>) => task),
    );
  });

  it('the start, the list and the result of a task in any order: the same in the end', async () => {
    const about = OUTPUTS.filter(
      (message) => isList(message) || message.subtype === 'task_started' || message.type === 'user',
    ).filter((message) => !isList(message));
    const lists = OUTPUTS.filter(isList);
    const calls = OUTPUTS.filter((message) => message.type === 'assistant');
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(about, { minLength: about.length }),
        fc.array(fc.nat(about.length), { minLength: lists.length, maxLength: lists.length }),
        async (shuffled, places) => {
          const order = [...shuffled];
          // The lists keep their own order: each is what runs at its time.
          for (const [at, place] of [...places].sort((a, b) => a - b).entries())
            order.splice(place + at, 0, lists[at]!);
          const { r, id } = await told([...calls, ...order]);
          expect(tasksOf(r, id)).toHaveLength(r.sessions.get(id)!.backgroundTasks);
          expect(tasksOf(r, id).map(facts)).toEqual(FIVE);
        },
      ),
      { seed: 20261222, numRuns: 20 },
    );
  });

  it('only the first line of a command, cut', async () => {
    const list = {
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: [{ task_id: 'b1', task_type: 'local_bash' }],
    };
    const start = { type: 'system', subtype: 'task_started', task_id: 'b1', tool_use_id: 'tu_1' };
    const call = (command: unknown) => claude.toolCall('tu_1', 'Bash', { command }).payload.message as Message;
    const command = async (value: unknown) => {
      const { r, id } = await told([call(value), list, start]);
      return tasksOf(r, id)[0]!.command;
    };
    expect(await command(`\n  cat > notes <<'E'\nprivate\nE`)).toBe("cat > notes <<'E'");
    expect(await command('测'.repeat(201))).toBe('测'.repeat(199) + '…');
    expect(await command(' \n ')).toBeUndefined();
    expect(await command(7)).toBeUndefined();
  });

  it('words like a result’s that name another file are no path', async () => {
    const said =
      'Command running in background with ID: b1. Output is being written to: /etc/passwd. You will be notified';
    const { r, id } = await told([
      { type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'b1', task_type: 'local_bash' }] },
      claude.toolResult('tu_1', said).payload.message as Message,
    ]);
    expect(tasksOf(r, id)[0]!.outputPath).toBeUndefined();
  });
});

describe('the look at the output file', () => {
  const path = (task: number) => `${DIR}/${FIVE[task]!.taskId}.output`;
  const AT = '2026-12-22T12:02:00.000Z';
  const output = (r: Rig, id: string, task: number) => {
    const { outputBytes, outputAt } = tasksOf(r, id)[task]!;
    return { outputBytes, outputAt };
  };
  const looks = (r: Rig, task: number) =>
    r.runner.of('statPath').filter(({ payload }) => (payload as { path: string }).path === path(task)).length;

  it('its size and when it last grew; nothing in it: no time; not there: neither, and no error', async () => {
    const { r, id } = await told(OUTPUTS);
    r.runner.putFile(DEVICE, path(0), 'line 1\nline 2\n', AT);
    r.runner.putFile(DEVICE, path(1), '', AT);
    await r.tick();
    expect(output(r, id, 0)).toEqual({ outputBytes: 14, outputAt: AT });
    expect(output(r, id, 1)).toEqual({ outputBytes: 0, outputAt: undefined });
    expect(output(r, id, 2)).toEqual({ outputBytes: undefined, outputAt: undefined });
    // A sub agent's is a link to its whole record.
    expect(r.runner.of('statPath').map(({ payload }) => payload)).toEqual(
      [0, 1, 2, 4].map((task) => ({ path: path(task) })),
    );
    r.runner.removeFile(DEVICE, path(0));
    await r.tick(MINUTE);
    expect(output(r, id, 0)).toEqual({ outputBytes: undefined, outputAt: undefined });
  });

  it('only a command’s: of a task of another kind no file is looked at, whatever is said of it', async () => {
    const said = 'Command running in background with ID: a1. Output is being written to: /tmp/tasks/a1.output. You will be';
    const { r, id } = await told([
      { type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'a1', task_type: 'local_agent' }] },
      claude.toolResult('tu_1', said).payload.message as Message,
    ]);
    expect(tasksOf(r, id)[0]!.outputPath).toBe('/tmp/tasks/a1.output');
    await r.tick(MINUTE);
    expect(r.runner.of('statPath')).toEqual([]);
  });

  it('once a minute at most, and written only when it changed', async () => {
    const { r, id } = await told(OUTPUTS);
    r.runner.putFile(DEVICE, path(0), 'a', AT);
    const writes: string[] = [];
    r.sessions.onChange((change) => writes.push(change.sessionId));
    for (let second = 0; second < 180; second++) {
      r.runner.putFile(DEVICE, path(0), 'a'.repeat(second + 1));
      await r.tick(1_000);
    }
    expect(looks(r, 0)).toBe(3);
    expect(writes).toHaveLength(3);
    expect(output(r, id, 0).outputBytes).toBe(121);
    await r.tick(MINUTE);
    expect(output(r, id, 0).outputBytes).toBe(180);
    writes.length = 0;
    for (let minute = 0; minute < 5; minute++) await r.tick(MINUTE);
    expect(looks(r, 0)).toBe(9);
    expect(writes).toEqual([]);
  });

  it('what is known of a file stays across lists; an answer after the task or the process is gone changes nothing', async () => {
    const { r, id } = await told(OUTPUTS);
    r.runner.putFile(DEVICE, path(0), 'abc', AT);
    await r.tick();
    const lists = OUTPUTS.filter(isList);
    r.runner.device(DEVICE).emit(id, event(lists[0]!));
    await r.settle();
    expect(tasksOf(r, id)).toHaveLength(1);
    expect(output(r, id, 0)).toEqual({ outputBytes: 3, outputAt: AT });
    r.runner.hold('statPath');
    r.runner.putFile(DEVICE, path(0), 'abcdef', AT);
    await r.tick(MINUTE);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    r.runner.pending('statPath')[0]!.resolve();
    await r.settle();
    expect(tasksOf(r, id)).toEqual([]);
    await r.tick(MINUTE);
    expect(r.runner.pending('statPath')).toEqual([]);
  });
});
