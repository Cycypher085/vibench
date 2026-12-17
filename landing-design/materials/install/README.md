# 安装，三步

第一轮 A 的第 5 段（2026-11-15）：三张卡片，每张一条命令和复制按钮。

1. 装到 Mac：`curl -fsSL https://vibench.dev/install.sh | sh`（地址是占位的）。
2. 初始化：`vibench setup`。
3. 手机扫码：`app.vibench.dev`。

## 和原稿的不同

- 说明文字按 `kb/docs/deployment.md`「`install.sh`」「`vibench setup`」改准：setup 设登录密码、接入中转、检查 Claude Code 和 Codex 登没登录，最后打印配对二维码；iPhone 要先添加到主屏幕再配对，才收得到推送；托管的中转要邀请码，也可以自建。
- 去掉了原稿紧跟着的「开源与要求」一段（协议写成了 Apache-2.0，实际是 AGPL-3.0-only）。

## 已知的简化

- 第 1 步的地址没定（`landing-design/AGENTS.md`「还没定的事」）。真实的 `install.sh` 现在还要带 `--package`，默认地址接上之后才是这条命令。
