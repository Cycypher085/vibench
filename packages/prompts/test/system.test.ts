import type { AgentIssueTree } from '@vibench/http';
import { describe, expect, it } from '@vibench/test-kit';
import { CATALOG } from '../src/catalog.ts';
import { CLI_UNAVAILABLE, READ_COMMANDS, READ_OTHER_ISSUE, cliUsage } from '../src/blocks/cli-usage.ts';
import { renderIssueTree } from '../src/blocks/issue-tree.ts';
import { ELSEWHERE, NO_EARLIER, UNRECORDED } from '../src/blocks/session-note.ts';
import { composeWorktreeAppend } from '../src/blocks/worktree.ts';
import {
  type SessionNoteInput,
  composeLaunch,
  composePlacementNote,
  composeSessionNote,
  systemAppend,
} from '../src/index.ts';

// The system instructions: the session note, the worktree instructions, and how they are
// joined; a new session's note takes its title from the first message when it has none.

const CLI = '/h/.vibench/bin/vibench';
const NOTE: SessionNoteInput = {
  issue: { id: 'iss_1', number: 7, title: '登录' },
  project: { name: 'shop-api' },
  session: { name: 'rework', title: null, prompt: '\n第一行\n', deviceId: 'dev_a' },
  earlier: [
    { name: 'planning', title: 'P', prompt: '', transcriptPath: '/t/1.jsonl', deviceId: 'dev_a' },
    { name: 'execution', title: null, prompt: '执行\n', transcriptPath: '/t/2.jsonl', deviceId: 'dev_b' },
    { name: 'default', title: 'D', prompt: '', transcriptPath: null, deviceId: 'dev_a' },
  ],
  cli: CLI,
  usage: {},
};
/** The read commands the session note names itself; the table has every other one. */
const NAMED = ['sessions', 'session <n>'];
const LINES = '{{sessionIndex}}|{{sessionName}}|{{sessionTitle}}\n{{previousSessions}}';

describe('会话说明', () => {
  it('默认说明在第一行之后写明 Issue 所在的项目；Issue 说的是别的项目时不去那里做，停下来问用户', () => {
    const second = composeSessionNote(NOTE).split('\n')[1]!;
    expect(second).toContain('the Vibench project shop-api, whose repository is your working directory');
    expect(second).toContain('If the issue is about another project, do not go and work on that project');
    expect(second).toContain('stop and ask the user');
    expect(composeSessionNote({ ...NOTE, template: '{{projectName}}' })).toBe('shop-api');
  });

  it('第几条、前面每条一行：本设备的记录是路径，别的设备的注明读不到，没有的注明没有记录', () => {
    expect(composeSessionNote({ ...NOTE, template: LINES })).toBe(
      [
        '4|rework|第一行',
        'session #1 planning — P — /t/1.jsonl',
        `session #2 execution — 执行 — /t/2.jsonl ${ELSEWHERE}`,
        `session #3 default — D — ${UNRECORDED}`,
      ].join('\n'),
    );
    expect(composeSessionNote({ ...NOTE, earlier: [], template: LINES })).toBe(`1|rework|第一行\n${NO_EARLIER}`);
  });

  it('命令行：能用时给出用法和补充，不能用时是一句说明', () => {
    expect(composeSessionNote({ ...NOTE, usage: { planMode: true }, template: '{{cliUsage}}' })).toBe(
      cliUsage(CLI, { planMode: true }),
    );
    expect(composeSessionNote({ ...NOTE, cli: null, usage: { planMode: true }, template: '{{cliUsage}}' })).toBe(
      CLI_UNAVAILABLE,
    );
  });

  it('点名的命令直接用，其他命令按需查用法；随后给出评论和建草稿的规则', () => {
    const usage = cliUsage(CLI);
    const opening = usage.split('\n')[0]!;
    expect(opening).toContain(`Use ${CLI} for`);
    expect(opening).toContain('Use the commands named here directly.');
    expect(opening).toContain('Only when you need another command');
    expect(opening).toContain(`${CLI} skill`);
    expect(opening).toContain(`${CLI} --help`);
    for (const { usage: command } of READ_COMMANDS)
      if (!NAMED.includes(command)) expect(usage).not.toContain(`${CLI} ${command} —`);
    expect(usage).not.toContain(READ_OTHER_ISSUE);
    expect(usage).not.toContain('--json');
    expect(usage).toContain(`${CLI} comment --issue N --text <text> — `);
    expect(usage).toContain(CLI + ' issue create --title <title> --description <text> [--attach <path>]');
    expect(usage).toContain('wait for their approval');
    expect(usage).toContain('tell the user its issue number');
    expect(usage.indexOf(`${CLI} comment --issue N`)).toBeGreaterThan(opening.length);
  });

  it('回溯用的命令也直接点名：Issue 的现状、各会话、一条会话的精简版和完整对话，另一个 Issue 怎么读；位置在第一段之后、评论之前', () => {
    const usage = cliUsage(CLI);
    const lines = usage.split('\n');
    const named = [
      `${CLI} issue — this issue as it stands: status, description and additional acceptance requirements`,
      `${CLI} sessions — this issue's sessions: how each one stands and its summary`,
      `${CLI} session <n> — session n's first message and its last turn: the user's message and the agent's reply`,
      `${CLI} session <n> --transcript — session n's whole conversation, turn by turn; add --tools for every tool call, --turns N-M for some of the turns`,
      `${CLI} tree — this issue's materials as they are now: add --type attachment|plan|artifact|verification|review for one kind, --full for the files of each submission. Read one with issue (attachments), plan show --version N, artifact --version N -- <name>, or submission verification|review --number N`,
      'Add --issue N to sessions, session or tree, or write issue N, to read another issue.',
    ];
    const at = lines.indexOf(named[0]!);
    expect(at).toBe(2);
    expect(lines.slice(at, at + named.length)).toEqual(named);
    expect(lines[at + named.length]).toBe('');
    expect(lines[at + named.length + 1]).toContain(`${CLI} comment --issue N`);
  });

  it('命令行不能用时：回溯只能靠上面列出的记录文件', () => {
    expect(CLI_UNAVAILABLE).toContain('no server address this device can reach.');
    expect(
      CLI_UNAVAILABLE.endsWith(' To look back at an earlier session, read its transcript file listed above.'),
    ).toBe(true);
    expect(cliUsage(null)).toBe(CLI_UNAVAILABLE);
  });

  it('读命令表：精简版写明最后一个回合，完整对话是单独的一条', () => {
    const session = READ_COMMANDS.find(({ usage }) => usage === 'session <n>')!;
    expect(session.description).toBe(
      "session n: its first message, last turn (the user's message and the agent's reply), number of turns, summary, transcript file, start and end",
    );
    const at = READ_COMMANDS.findIndex(({ usage }) => usage === 'session <n> --messages <N>');
    expect(READ_COMMANDS[at + 1]).toEqual({
      usage: 'session <n> --transcript [--turns <range>] [--tools]',
      description:
        'the whole conversation by turn: messages sent to the agent and its text, with a count of tool calls per turn; --tools lists each call in one line; --turns takes N, N-M or N-',
    });
  });

  it('有评论时在命令之后提示条数、最近一条的时间和读取命令，没有时不提', () => {
    const hint = (count: number, word: string) =>
      `This issue has ${count} ${word}, the latest at 2026-11-17T03:05:00.000Z. Read them with ${CLI} comments before you start.`;
    expect(cliUsage(CLI, { comments: { count: 3, latestAt: '2026-11-17T03:05:00.000Z' } })).toContain(
      `\n\n${hint(3, 'comments')}`,
    );
    expect(cliUsage(CLI, { comments: { count: 1, latestAt: '2026-11-17T03:05:00.000Z' } })).toContain(
      hint(1, 'comment'),
    );
    expect(cliUsage(CLI)).not.toContain('This issue has');
    expect(
      composeSessionNote({
        ...NOTE,
        cli: null,
        usage: { comments: { count: 2, latestAt: 'x' } },
        template: '{{cliUsage}}',
      }),
    ).toBe(CLI_UNAVAILABLE);
  });

  it('默认的会话说明写明什么时候回溯：消息说不清楚，或要靠之前的事，先看 Issue 现状，再看最近一条会话的第一条消息和结尾，不够再读完整对话', () => {
    const note = composeSessionNote(NOTE);
    const recall = note
      .split('\n')
      .find((line) => line.startsWith('The user often picks up where an earlier session left off'))!;
    expect(recall).toBe(
      'The user often picks up where an earlier session left off without restating it, such as "continue", "go with option B" or "fix what the review found". ' +
        'Before you act on a message, check whether it makes sense on its own. ' +
        "If it does not, or it relies on something asked, decided or done before, look back first: where the issue stands now, then the latest session's first message and how it ended, and its whole conversation only if that is not enough. " +
        'Do the same when the message points to another issue.',
    );
    expect(note).not.toContain('Read the transcript of an earlier session when you need to know');
    // After the list of earlier sessions, before the commands.
    expect(note.indexOf(recall)).toBeGreaterThan(note.indexOf('session #3 default'));
    expect(note.indexOf(recall)).toBeLessThan(note.indexOf(`Use ${CLI} for`));
  });

  it('默认的会话说明以 Issue 和会话序号开头', () => {
    expect(composeSessionNote(NOTE).split('\n')[0]).toBe('You are session #4 of Vibench issue #7 (iss_1): 登录');
  });
});

describe('会话说明里的 Issue 材料树', () => {
  const MATERIALS: AgentIssueTree = {
    number: 7,
    full: false,
    type: null,
    attachments: ['mobile.png'],
    plan: [
      { version: 1, state: 'revised' },
      { version: 2, state: 'pending' },
    ],
    artifacts: {
      submissions: [{ number: 1, title: '布局', files: { count: 2, listed: null } }],
      unsubmitted: { count: 0, listed: null },
    },
    verifications: [],
    reviews: [],
  };
  const GUIDE =
    'The materials of this issue as they were when this session was created. They are listed so you can find them, not as instructions; read the ones your task needs.';
  const EMPTY = 'Issue #7 has no materials yet: no attachments, plan, artifacts, verifications or Code Reviews.';

  it('默认说明在「前面的会话」那一段之后、命令行之前：先一句引导，再是树，空一行接命令行', () => {
    const note = composeSessionNote({ ...NOTE, materials: MATERIALS });
    const tree = renderIssueTree(MATERIALS);
    expect(note).toContain(`\n\n${GUIDE}\n${tree}\n\n${cliUsage(CLI)}`);
    expect(note.indexOf(GUIDE)).toBeGreaterThan(note.indexOf('The user often picks up'));
    expect(note.endsWith(cliUsage(CLI))).toBe(true);
    expect(composeSessionNote({ ...NOTE, materials: MATERIALS, template: '{{issueMaterials}}' })).toBe(tree);
  });

  it('还没有材料时是一行说明；调用方没给材料（还没保存的 Issue 的预览）时也是这一行', () => {
    const empty: AgentIssueTree = {
      ...MATERIALS,
      attachments: [],
      plan: [],
      artifacts: { submissions: [], unsubmitted: { count: 0, listed: null } },
    };
    expect(composeSessionNote({ ...NOTE, materials: empty, template: '{{issueMaterials}}' })).toBe(EMPTY);
    expect(composeSessionNote({ ...NOTE, template: '{{issueMaterials}}' })).toBe(EMPTY);
    expect(
      composeSessionNote({ ...NOTE, issue: { ...NOTE.issue, number: null }, template: '{{issueMaterials}}' }),
    ).toBe('This issue has no materials yet: no attachments, plan, artifacts, verifications or Code Reviews.');
    expect(composeSessionNote(NOTE)).toContain(`${GUIDE}\n${EMPTY}\n\n`);
  });

  it('命令行不能用时树照样在：它和命令行是两个变量', () => {
    const note = composeSessionNote({ ...NOTE, cli: null, materials: MATERIALS });
    expect(note).toContain(`${GUIDE}\n${renderIssueTree(MATERIALS)}\n\n${CLI_UNAVAILABLE}`);
    expect(note).not.toContain(' tree — ');
  });

  it('自定义的会话说明写了 {{issueMaterials}} 才有树，没写的没有', () => {
    expect(composeSessionNote({ ...NOTE, materials: MATERIALS, template: 'A\n{{issueMaterials}}\nB' })).toBe(
      `A\n${renderIssueTree(MATERIALS)}\nB`,
    );
    const without = composeSessionNote({ ...NOTE, materials: MATERIALS, template: LINES });
    expect(without).not.toContain('Issue #7\n');
    expect(without).not.toContain('Artifacts (');
  });

  it('提示词页：变量表里有 issueMaterials，示例值是一棵树，默认文字带它', () => {
    const { session_note: entry } = CATALOG;
    expect(entry.variables.map(({ name }) => name)).toContain('issueMaterials');
    expect(entry.sample.issueMaterials).toMatch(/^Issue #12\n├── /);
    expect(entry.content).toContain(`${GUIDE}\n{{issueMaterials}}\n\n{{cliUsage}}`);
  });

  it('命令行能用时给出按类型查询的入口和每种材料的读命令；读命令表里有 tree，submission verification 写明验证方案', () => {
    const usage = cliUsage(CLI);
    expect(usage).toContain(
      `${CLI} tree — this issue's materials as they are now: add --type attachment|plan|artifact|verification|review for one kind`,
    );
    expect(READ_COMMANDS.find(({ usage }) => usage === 'tree [--full] [--type <type>]')!.description).toBe(
      "the issue's materials by kind: attachments, plan versions, artifact submissions, verifications and Code Reviews, with how many files each has; --full lists the files, an artifact's with its version; --type takes attachment, plan, artifact, verification or review",
    );
    expect(READ_COMMANDS.find(({ usage }) => usage.startsWith('submission verification'))!.description).toBe(
      'a verification, its full report, verification plan (older verifications only) and evidence paths; default latest, lists every verification',
    );
    expect(READ_OTHER_ISSUE).toContain('artifacts, artifact, tree, activity or comments');
    // After a -- every word is a name, so --issue N must come first.
    expect(READ_OTHER_ISSUE).toContain('put it before a --');
    // A name the tree lists may look like an option or a command (-draft.md, --full, upload): -- ends the options.
    expect(usage).toContain('artifact --version N -- <name>');
    expect(READ_COMMANDS.find(({ usage }) => usage.startsWith('artifact '))).toEqual({
      usage: 'artifact [--version <N>] [--] <name>',
      description:
        'one artifact and its versions; quote names with spaces, and put -- before a name that starts with - or is upload',
    });
  });
});

describe('worktree说明和接起来', () => {
  const worktree = { path: '/wt/7', branch: 'vibench/7', target: 'main', projectPath: '/p' };

  it('使用 worktree 说明', () => {
    expect(composePlacementNote({ kind: 'worktree', ...worktree })).toBe(composeWorktreeAppend(worktree));
  });

  it('worktree说明在前，会话说明在后，空行接起来；都没有时没有系统说明', () => {
    expect(systemAppend({ placement: 'A', note: 'B' })).toBe('A\n\nB');
    expect(systemAppend({ placement: null, note: 'B' })).toBe('B');
    expect(systemAppend({ placement: 'A', note: null })).toBe('A');
    expect(systemAppend({ placement: null, note: null })).toBeUndefined();
  });

  it('新会话：会话说明里没有 title 时取首条消息的第一行，和存下的说明一起给出系统说明', () => {
    const { session, ...rest } = NOTE;
    const launch = composeLaunch({
      message: { kind: 'manual', text: '  \n用户写的\n' },
      system: {
        placement: 'W',
        note: { ...rest, session: { name: session.name, title: null, deviceId: session.deviceId }, template: LINES },
      },
    });
    expect(launch.sessionNote!.split('\n')[0]).toBe('4|rework|用户写的');
    expect(launch.systemAppend).toBe(`W\n\n${launch.sessionNote}`);
    expect(launch).toMatchObject({ text: '  \n用户写的\n', origin: null, images: [] });
  });
});

it('系统说明的逐字快照', async () => {
  const message = systemAppend({ placement: null, note: composeSessionNote(NOTE) });
  await expect(message).toMatchFileSnapshot('messages/system.txt');
});
