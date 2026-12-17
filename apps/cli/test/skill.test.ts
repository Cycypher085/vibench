import { expect, test } from 'bun:test';
import { READ_COMMANDS, READ_OTHER_ISSUE } from '@vibench/prompts';
import { parseClientArgs } from '../src/client-args.ts';
import { renderSkill } from '../src/skill.ts';
import { run } from './support/run.ts';

/** The commands a skill's table gives, as written there. */
function tableCommands(text: string, cli: string): string[] {
  return [...text.matchAll(new RegExp(`^\\| \`${cli} ([^\`]+)\``, 'gm'))].map(([, command]) => command!);
}

/** A command of the table filled in as a reader would: optional parts kept, placeholders replaced. */
function filled(command: string, values: Record<string, string>): string[] {
  return command.split(' ').map(word => word.replace(/^\[+|\]+$/g, '')).map(word => values[word] ?? word);
}

test('离线生成 skill，会话说明在登录之前，每条读命令使用自己的路径', async () => {
  const cli = '/test/bin/vibench';
  const text = renderSkill(cli, false);
  expect(text).toStartWith('---\nname: vibench\ndescription:');
  expect(text.split('---\n')[2]!.trimStart().split('\n')[0]).toContain(`${cli} skill\` 看会话里的用法，不要登录`);
  expect(text).toContain(cli + ' login --name');
  expect(text).toContain('--wait 60');
  for (const { usage } of READ_COMMANDS) {
    if (usage.startsWith('plan download')) continue;
    const [command, ...rest] = usage.split(' ');
    const clientUsage = usage === 'issues' ? 'issues' : usage === 'issue [N]' ? 'issue N' : [command, '--issue N', ...rest].join(' ');
    expect(text).toContain(cli + ' ' + clientUsage);
  }
  expect(renderSkill("/test/it's here/vibench", false)).toContain("'\\''s here/vibench' whoami");
  expect(text).toContain(cli + ' comments --issue N');
  for (const word of [cli + ' issue create', '--attach', '![[' , '--start', '草稿', '序号', cli + ' comment --issue',
    '20 分钟', cli + ' login --new', cli + ' login --wait 0']) expect(text).toContain(word);
  expect(text.split('\n').find(line => line.includes(cli + ' comment --issue'))).toContain('--project');
  expect(text).not.toContain('plan download');
  expect(text).not.toContain('this one');
  expect(text).toContain('VIBENCH_SERVER');
  expect(text).toContain('4631');
  expect(text).toContain('本机浏览器入口或手机上的托管 Web');
  expect(text).toContain('client_not_allowed');
  expect(text).toContain('不要从 Server 地址推算 Web 地址');
  expect(await run(['skill'], {})).toEqual({ code: 0, stderr: '', stdout: renderSkill('vibench', false) });
});

test('会话外 skill 的读命令照原样填上实参就选中那个 Issue：--issue 写在 -- 之前，像选项或像 upload 的产物名也读得到', () => {
  const cli = '/test/bin/vibench';
  const commands = tableCommands(renderSkill(cli, false), cli);
  for (const command of commands.filter(command => command.includes(' --issue N')))
    expect([command, command.indexOf('--issue N') < command.indexOf('[--]') || !command.includes('[--]')]).toEqual([command, true]);
  const artifact = commands.find(command => command.startsWith('artifact '))!;
  expect(artifact).toBe('artifact --issue N [--version <N>] [--] <name>');
  for (const name of ['upload', '--full', '-draft.md', '--issue']) {
    const argv = filled(artifact, { N: '7', '<N>': '2', '<name>': name });
    expect([name, parseClientArgs(argv).command]).toEqual([name, { kind: 'artifact', name, issue: 7, version: 2, json: false }]);
  }
  // --project and --json are added by the reader: the skill says where they go.
  const text = renderSkill(cli, false);
  expect(text).toContain('`--project`、`--json` 这些选项都写在 `--` 之前');
  const placed = filled(artifact, { N: '7', '<N>': '2', '<name>': 'upload' });
  placed.splice(placed.indexOf('--'), 0, '--project', 'Example', '--json');
  expect(parseClientArgs(placed)).toMatchObject({ project: 'Example', command: { kind: 'artifact', name: 'upload', issue: 7, version: 2, json: true } });
});

test('会话内离线输出本项目的用法，读命令用默认条目，写命令注明角色', async () => {
  const cli = '/test/bin/vibench';
  const text = renderSkill(cli, true);
  for (const { usage, description } of READ_COMMANDS) {
    expect(text).toContain(`\`${cli} ${usage}\` | ${description}`);
  }
  expect(text).toContain(READ_OTHER_ISSUE);
  for (const word of ['本会话的 Issue', '--json', cli + ' comment --issue N --text', cli + ' issue create',
    '--description-file', '--attach', '![[', '本项目的草稿', 'Reporter', cli + ' --help']) expect(text).toContain(word);
  for (const word of ['---\nname:', 'login', '--start', '--force']) expect(text).not.toContain(word);
  expect(await run(['skill'], { VIBENCH_SESSION: '' })).toEqual({ code: 0, stderr: '', stdout: renderSkill('vibench', true) });
});
