import { READ_COMMANDS, READ_OTHER_ISSUE } from '@vibench/prompts';

function createExample(cli: string): string {
  return `可用 \`${cli} issue create --title "登录页布局" --description '调整 ![[layout.png]] 中的间距' --attach ./layout.png\`。长描述用 \`--description-file <路径>\` 原样读取。每张图各给一个 \`--attach\`，用 \`![[文件名]]\` 指定位置；同名图按顺序在扩展名前加 -2、-3。`;
}

function sessionSkill(cli: string): string {
  const commands = READ_COMMANDS.map(({ usage, description }) => `| \`${cli} ${usage}\` | ${description} |`);
  return `这是 Vibench 会话里的用法。读取 Issue 详情时默认读本会话的 Issue。

| 命令 | 用途 |
|---|---|
${commands.join('\n')}

${READ_OTHER_ISSUE}
读命令可加 \`--json\`，同样写在 \`--\` 之前。

做事会话用 \`${cli} comment --issue N --text "评论原文"\` 在本项目的 Issue 上写评论。给本 Issue 写也要指定序号。
只有做事会话能按用户要求建本项目的草稿。${createExample(cli)}

只有 Reporter 能交 report，用法在 Reporter 的提示词里。全部命令和选项见 \`${cli} --help\`。
`;
}

export function renderSkill(executable: string, session: boolean): string {
  // Installed paths may contain whitespace, quotes or shell metacharacters.
  const cli = /^[\w./-]+$/.test(executable) ? executable : "'" + executable.replaceAll("'", "'\\''") + "'";
  if (session) return sessionSkill(cli);
  const commands = READ_COMMANDS.filter(({ usage }) => !usage.startsWith('plan download')).map(({ usage, description }) => {
    if (usage === 'issues') return `| \`${cli} issues\` | 列出未结束的 Issue；加 \`--all\` 全列，或加 \`--status s1,s2\` 筛选。 |`;
    if (usage === 'issue [N]') return `| \`${cli} issue N\` | ${description} |`;
    const detail = usage === 'sessions' ? '按序号列出这个 Issue 的会话，并标出主会话。' :
      usage === 'artifacts' ? '列出每个产物的最新版本、提交、会话和文件在主机上的路径。' : description;
    // Right after the command: an option after `--` would be taken for the name.
    const [command, ...rest] = usage.split(' ');
    return `| \`${cli} ${[command, '--issue N', ...rest].join(' ')}\` | ${detail} |`;
  });
  return `---
name: vibench
description: 当用户问起 Vibench 里的项目、Issue、有什么在等自己处理，或要求回顾、创建 Issue、附图或留评论时，使用 Vibench 命令行。
---

在 Vibench 启动的会话里，运行 \`${cli} skill\` 看会话里的用法，不要登录。

在其他设备上，连接主机的 tailnet 地址。例如主机名为 mini.example.ts.net 时，运行 \`export VIBENCH_SERVER=http://mini.example.ts.net:4631\`，也可以给命令加 \`--server <地址>\`。
先运行 \`${cli} whoami\` 确认 Server、客户端名字和权限。未登录时运行 \`${cli} login --name "终端 Agent" --wait 60\`。
看到验证码和批准链接就原样转告用户，请用户核对后批准。用户也可以从本机浏览器入口或手机上的托管 Web 打开「账号 → 命令行客户端」，输入验证码批准。不要从 Server 地址推算 Web 地址。等待超时（退出码 4）后再次运行 \`${cli} login\` 会继续同一个申请。申请有效期为 20 分钟；用户批准后用 \`${cli} login --wait 0\` 立即查一次并收下令牌。要换验证码才用 \`${cli} login --new\`。

用 \`${cli} overview\` 看各项目哪些 Issue 轮到用户、哪些在工作中或已搁置；用 \`${cli} projects\` 看项目名字、id 和目录。
在项目目录或子目录里直接读取，其他目录加 \`--project 项目名或id\`。重名或多设备目录相同时用 id。

| 命令 | 用途 |
|---|---|
${commands.join('\n')}

把 N 换成项目里的 Issue 序号（不带 #）；读命令可加 \`--json\`。\`--project\`、\`--json\` 这些选项都写在 \`--\` 之前，\`--\` 之后只写产物名。

用户要求建 Issue 时，默认建草稿。${createExample(cli)}项目目录外加 \`--project 项目id\`。
只有用户明确要求启动时才加 \`--start\`。建完把 Issue 序号和状态告诉用户；若已建但未能启动，一并转告原因。
在已有 Issue 上留评论用 \`${cli} comment --issue N --text "评论原文"\`，项目目录外加 \`--project 项目id\` 指定项目。评论需要「读 + 创建」或「读 + 创建 + 启动」权限。遇到 \`client_not_allowed\` 或提示缺少权限时，请用户在上述 Web 账号页调整这个客户端的权限。
`;
}
