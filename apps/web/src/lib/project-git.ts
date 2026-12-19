export function gitInitCommand(path: string) {
  return `git init '${path.replaceAll("'", `'\\''`)}'`;
}

export function notGitText(device: string) {
  return `这个项目的文件夹不是 git 仓库，Issue 不能单独开会话。开一个 Coordinator，把这个 Issue 交给它做；想单独开会话，先在「${device}」的终端运行下面这条命令，再回来启动。`;
}
