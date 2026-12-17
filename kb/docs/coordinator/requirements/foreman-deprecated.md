## Foreman (now called coordinator)

目前 issue 有下面两种模式：
- 直接执行
- planning - execution


通过 Foreman, 新开启的对话被提示词约束，不做代码执行，只和用户探讨需求，确定方案，并把工作分配到 issue 里，并监控 issue 的进展，根据其变化和结果规划后续工作

Foreman 自动被安装系统自带的 skills, 可以 CRUD+run issues

补充（2026-09-30）：
- 名字：Foreman（原暂名 bench chat）。Foreman 是车间领班，不亲手干活，负责派活、巡视、安排下一步，和 vibench 的工作台比喻一致。没选的名字：Plan / Planner（已有 plan mode 和 Plan 审阅）、Dispatch / Orchestrator（Dispatcher 已是模块名）、Conductor（和一款同类产品同名）
- 范围：只管一个项目内的工作
- 每个项目里可以开多个 Foreman chat（session）


### 2026-10-07

前几天我一直在想用哪个词来表示那个用来统筹协调的-绘画。当时我只想到了“统筹”这个词，找了半天没有找到合适的词，最后选了 foreman。刚才终于想到了，不是统筹而是协调啊，协调——coordinator

### 2026-10-10


Claude Projects 相当于给项目安排一个总管 Agent。用户只需要不断提出需求，它就会自动拆分任务，再分配给多个 Claude Code 会话同时干活。每个会话独立写代码、跑测试、提交 PR，完成后向总管汇报，不用用户自己分配任务和盯进度。

这些会话共享项目资料和记忆，默认在云端运行，关掉电脑也能继续干活。如果任务需要使用本地文件或软件，也可以指定在自己的电脑上执行。

https://x.com/ClaudeDevs/status/2121375309287301360

In a project, Claude coordinates your tasks across parallel threads. The coordinator is now much more proactive. It answers your questions in the project chat and gives you updates on the status of your ongoing threads.
