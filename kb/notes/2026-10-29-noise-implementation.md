---
created: 2026-10-29
tags: [noise, cryptography, hosted-pwa, research]
---

## 协调者摘要（hpr-noise）

- 推荐 noble 2.4.0 三库上的专用 NK 状态机，参考并收紧 Paseo 的 400 行核心；目标套件准确、纯 JS、依赖和包体积小。
- Node 24.18.0／Chromium 156.0.8078.4／WebKit 27.2 各通过 **2 条上游向量 + 17 项行为 + 8 项保护 = 27 项**。
- 原样命令：`mise exec node@24 -- node run-node.mjs > evidence/node.json`；`mise exec node@24 -- node run-browsers.mjs > evidence/browsers.log 2>&1`，在下文工作目录执行。
- 输出：`tmp/hosted-pwa-relay/work/hpr-noise/evidence/{node,chromium,webkit}.json`、`browsers.log`；完整复现见第 5 节。
- 最终 1 MB／10 MB 加密中位数：Node **3.413／35.111 ms**；Chromium **3.6／35.3 ms**；WebKit **4／41 ms**。
- 否决 noise-handshake 4.2.0：固定 BLAKE2b，且复现 nonce 低 32 位回绕。
- 否决 noise-protocol 3.0.2：固定 BLAKE2b；2023 年后未见发布，不能直接满足 SHA256 套件。
- 不选 noise-c.wasm 0.4.0：三端各过 2 条向量，但 npm 版本发布于 2018 年，资源装载、CSP 和维护成本更高；保留为测试参考。
- F1／高／Paseo `noise/cipher-state.ts`：`clear()` 后原始 API 可明文透传；不得暴露给业务，保护原型已覆盖。
- F2／高／Paseo `noise/`：认证失败未永久封死状态、运输长度未在核心检查；连接边界必须负责关闭和限长。
- F3／高／noise-handshake `cipher.js`：nonce 0 与 2³² 同密钥同明文产生相同密文，证据 `evidence/noise-handshake-nonce.json`。
- 第 3 期 spec 输入见第 6 节；未验证 iPhone 主屏幕 App、网络和流式隧道集成，原型不等于安全审计。
- 无提交；只新增本报告和指定 tmp 目录。未改 kb/plans、仓库源码／依赖、live 或系统设置；交协调者采纳选型和补强要求。

## 1. 选型结论与范围

建议新增 `packages/noise`（包名建议 `@vibench/noise`），只实现 `Noise_NK_25519_ChaChaPoly_SHA256`，由 Server 与 Web 共用；不把运行时代码放进只有类型的 `packages/http`，也不把它并入 Dispatcher 协议。最终包名由第 3 期 spec 协调。

采用 `@noble/curves`、`@noble/ciphers`、`@noble/hashes`，本次均锁定 2.4.0。X25519、ChaCha20-Poly1305、SHA256、HMAC 使用原语库，状态机按规范实现。可以从 Paseo 的三个核心文件派生，明确保留 Apache-2.0 来源，而不是重新发明加密算法。Paseo 的外围协议、旧版兼容、base64 封装与 hello 重试不应一并移植。

此建议的责任边界：我们仍需要维护约 400 行状态机及其安全边界。noble 的原语审计不覆盖我们的状态机、Paseo 的协议、隧道权限或 XSS。两条标准向量证明与两份上游实现的目标路径一致，不代表穷尽协议安全性。

规范来源为 [Noise rev 34](https://noiseprotocol.org/noise.html)，重点核对 §3 消息长度、§5 对象和失败处理、§7.7 NK 的载荷安全属性、§11.3 rekey、§12.3 nonce 编码。快照在工作目录 `noise-spec.md`。

## 2. 候选逐项比较

下表体积是 Vite 8.3.5、ES2022、ES module library build、minify 后的实际输出；gzip 为 Node `gzipSync`，单位字节。它是供比较的完整导出包，实际 Web 按需导入可能更小。依赖数量按 npm 直接运行时依赖计算，非完整供应链总数。

| 候选 | 套件与 API | 平台、依赖 | 发布、许可 | 实测包体积／gzip | 结果 |
|---|---|---|---|---|---|
| noble + 专用 NK | 精确目标套件；Uint8Array 同步 API；nonce 用 bigint | 3 个直接依赖；curves 另依赖同版本 hashes，去重后仍共 3 库；无 Node 内置、native addon 或 wasm；只需 `crypto.getRandomValues`，不用 `crypto.subtle` | 三库 2.4.0 均 2026-08-27 发布，MIT；派生状态机 Apache-2.0 | **62023／19775**，含保护原型、不含测试 | 推荐；三端完整测试通过 |
| noise-handshake 4.2.0 | 支持 NK，硬编码 BLAKE2b，curve 参数不能换 hash；认证错误可抛出，但原始状态要由外层销毁 | 3 直接依赖；Node 使用 sodium-native，浏览器需另装可选 peer sodium-javascript，后者自身 7 个直接依赖 | 2025-12-01 发布；Apache-2.0 | **159066／42814** | Node 加载、Vite 打包通过；目标 SHA256 不支持；另有 nonce 风险 |
| noise-protocol 3.0.2 | README 明确只实现 `Noise_*_25519_ChaChaPoly_BLAKE2b`；CipherState 认证失败抛错，支持 nonce 溢出检查 | 4 直接依赖；同样 sodium-universal/native 与浏览器 sodium-javascript 路径 | 2023-01-12 发布；ISC | **169641／44977** | Node 加载、Vite 打包通过；不运行不适用的 SHA256 向量，不声称浏览器握手实测通过 |
| noise-c.wasm 0.4.0 | 支持目标套件，`HandshakeState` / `CipherState`；错误为 `NOISE_ERROR_*`；手动 free；导出的 `Rekey()` 实际抛 `Not implemented` | npm 无直接依赖，但内含 C/Emscripten 运行时；需要 wasm 文件、异步初始化，浏览器随机源用 getRandomValues；Node 分支使用 crypto/fs/path | npm 版本实际发布 **2018-10-07**（2022 modified 不是发布日期）；仓库最后提交 2021-01-09；包装器 0BSD，内含 noise-c 需另核对其许可 | JS **34289／8926** + wasm **159335／86085**；合计 **193624／95011** | 三端各过 2 向量；可用备选，但不推荐生产首选 |

源码依据：[noise-handshake 套件](https://github.com/holepunchto/noise-handshake/blob/dc1f9c4398fa4335bbfdca5c4af25fdfdba86057/noise.js)、[cipher](https://github.com/holepunchto/noise-handshake/blob/dc1f9c4398fa4335bbfdca5c4af25fdfdba86057/cipher.js)、[noise-protocol README](https://github.com/emilbayes/noise-protocol/blob/63342ad2dc47b0e7aca8d3739b733e8fbff8dd96/README.md)、[noise-c.wasm](https://github.com/nazar-pc/noise-c.wasm/tree/6f90da6ec74dd2e33e9f61fc7cd82f3ed580c175)、[noble-curves](https://github.com/paulmillr/noble-curves)、[noble-ciphers](https://github.com/paulmillr/noble-ciphers)、[noble-hashes](https://github.com/paulmillr/noble-hashes)。版本时间和依赖快照见 `evidence/npm-metadata.json`，clone 的完整 SHA 见 `evidence/source-commits.json`。

补充实测与局限：

- 两个 sodium 候选首次 Vite 构建因未安装可选 browser peer 失败；安装 `sodium-javascript@0.8.0` 后无需 alias 即打包成功。最终日志保存在 `evidence/candidates-build.log`。不能把“默认安装缺 peer”误报成完全不能打包。
- noise-handshake 用 `DataView.setUint32(4, counter, true)` 编码 nonce，未写高 32 位。`candidate-nonce.cjs` 在 Node 24 复现 0 与 4294967296 输出完全相同；这是候选原始 Cipher API 的缺陷，不是 Vibench 当前漏洞，也没有对外发送报告。
- noise-c.wasm 在 Node 24 的 streaming load 尝试把文件路径当 URL，打印警告后回退 ArrayBuffer 成功。浏览器构建发出 crypto/fs/path externalized 警告；实际访问浏览器路径时没有触发它们。Vite 不自动输出 wasm 文件，测试服务器显式提供了该资源。
- wasm 的运行需要 CSP 允许 WebAssembly 编译（通常加 `wasm-unsafe-eval`），与本次推荐方案的纯 JS CSP 不同。wasm 测试没有声称通过严格 CSP。
- sodium 浏览器依赖树里还有 wasm 优化路径；这里没有完整审计它们的 fallback/CSP 行为，因为套件已不符。不要把它们归为和 noble 同等简单的零 wasm 方案。
- wasm 的错误转换与失败状态 API 做了源码检查；三端实测限于初始化、向量握手和运输消息，没有把推荐方案的全部负向测试套到它上面。

## 3. Paseo 可借鉴部分与必须改变的边界

clone 位于 `tmp/hosted-pwa-relay/work/hpr-noise/paseo/`，固定 SHA `c4b4516890cc8d5c78911a314cfb2c1257a26db8`。

[Paseo NK 目录](https://github.com/getpaseo/paseo/tree/c4b4516890cc8d5c78911a314cfb2c1257a26db8/packages/relay/src/noise) 的 `index.ts` 241 行、`cipher-state.ts` 76 行、`symmetric-state.ts` 83 行，共 400 行。原型将三个文件原样复制到 `prototype/noise/`，以便明确区分“上游状态机通过向量”与“本次增加的保护”。`prototype/transport.ts` 是本次编写的连接边界原型。

可以复用的结构包括：NK 两条 token 序列、premessage 的 responder static 哈希、MixHash/MixKey/Split、两个方向独立 CipherState、little-endian 64 位 nonce、测试时注入 ephemeral。只保留 NK，减少无关模式和配置分支。

[Paseo secure-channel.ts](https://github.com/getpaseo/paseo/blob/c4b4516890cc8d5c78911a314cfb2c1257a26db8/packages/relay/src/secure-channel.ts) 才是新 Noise 模式的主要集成处（不要误看旧 `encrypted-channel.ts`）：握手后创建 SecureChannel，失败时 `markClosed()` 再清两方向密钥。`protected-records.ts` 在自己的分块层扣除 tag 和帧头，处理分块和重组。它的应用协议只用于理解边界，本任务不移植、不另行设计隧道消息格式。

必须明确补齐的地方：

1. **关闭状态独立于有没有密钥。** 原始 CipherState 的 key 为 null 表示握手尚未启用加密，`clear()` 后也置 null；随后直接调用 encrypt/decrypt 会返回输入。必须让销毁后的生产对象永久拒绝调用，并且不导出原始 CipherState。保护原型验证了关闭后 send/receive 都拒绝。
2. **任何接收错误都是连接终止。** Noise §5 允许运输认证失败后继续尝试，Paseo 原始 CipherState 也保留 nonce。本项目 PRD 更严格：篡改、重放、乱序都销毁双方向状态并关闭承载通道。这里并非上游违反 Noise，而是本项目调用契约不同。
3. **握手失败同样不可复用。** 上游 `readMessage` 抛错前可能已经 MixHash/MixKey；不能在原对象上重试。生产实现需要 `failed/closed` 状态和可清理的握手对象，超时／断线也销毁临时秘密。当前原型演示负向握手抛错，尚未实现完整握手生命周期包装。
4. **提前限长、限制内存。** 原始运输 CipherState 不检查 65535，上游 handshake write 在处理之后才检查长度。生产边界应在修改状态和分配大缓冲区前校验；拒绝大于上限的接收帧，不能先拼完整 HTTP 响应再切块。
5. **密钥所有权。** 上游接受调用方 Uint8Array 引用，split 会清 ephemeral secret；正式 API 应复制输入、禁止共享可变 key buffer，destroy 不得清掉 Server 持久静态私钥；清理中间 ck/temp key/DH 输出。JS GC 下只能做尽力清零，不能承诺内存绝无副本。

许可：Paseo 的 [LICENSE](https://github.com/getpaseo/paseo/blob/c4b4516890cc8d5c78911a314cfb2c1257a26db8/LICENSE) 是 Apache-2.0，带 `Copyright (c) 2025-present Mohamed Boudra`。若复制／改写代码，保留归属与许可副本、标明修改和来源 SHA；若上游相关分发含 NOTICE，应保留适用内容。本 clone 没找到 NOTICE 文件；不要凭空声称有。Web 分发也要带第三方许可／归属文件，不只仓库里留一份。noble 的 MIT 许可与归属也保留。原型已保存 `prototype/LICENSE.paseo`。这是对文件条款的实施归纳，不把“看过再重写”当成免除派生归属的办法。

## 4. 验证与性能证据

### 向量来源与通过数量

直接从上游 clone 提取，未用原型自己生成预期密文：

- [cacophony/vectors/cacophony.txt](https://github.com/centromere/cacophony/blob/8ee9d41e34a1a596cfa3ab12aa4069ff87dc1247/vectors/cacophony.txt)：精确套件筛选 1 条，含 2 条握手 + 4 条运输消息及 handshake hash。
- [snow/tests/vectors/snow.txt](https://github.com/mcginty/snow/blob/8ac60f51cfe3e010c84f0a454cc575ad9204fa12/tests/vectors/snow.txt)：精确套件筛选 1 条；其消息数和比较结果见 JSON。snow-extended 没有该套件条目。

这里的“官方向量”指任务指定的上游实现向量，不是 Noise 标准组织出具的认证。两个源是两条不同向量，不把双方、每条消息或重复运行计算成更多向量。核对两次握手密文、接收明文、运输双方向逐字节结果，cacophony 另核对期望 handshake hash；snow 无期望 hash 时核对双方一致。

| 运行时 | NK 向量 | 行为项 | 边界保护项 | 总计 |
|---|---:|---:|---:|---:|
| Node v24.18.0，darwin arm64 | 2/2 | 17/17 | 8/8 | 27/27 |
| Playwright Chromium 156.0.8078.4 | 2/2 | 17/17 | 8/8 | 27/27 |
| Playwright WebKit 27.2 | 2/2 | 17/17 | 8/8 | 27/27 |

17 项行为包括：随机 ephemeral 完整握手、20 次双向二进制往返；篡改单字节、重放、乱序、反射均拒绝；错误主机公钥、prologue 不一致、零点 DH、截短和篡改握手均抛错；首条 NK 握手可重放但旧运输消息对新会话失效；nonce 高 32 位不回绕、最终 nonce 后拒绝；错误调用顺序；上游 clear 透传和超长运输两个边界的复现。后两项 PASS 的意思是**风险被观察到**，不是原始核心本身通过安全验收。

8 项保护验证：篡改／重放／乱序／过短／超长接收之后，任何 send/receive 均拒绝；超长发送后关闭；重复 close 安全且不会透传；65519 明文边界成功。保护用例先写，缺失包装器时的失败记录为 `evidence/guard-before.log`，随后实现包装器并纳入三端测试。

浏览器用真实 headless 引擎运行同一份 Vite bundle，并通过 `crypto.getRandomValues` 生成新密钥；页面 CSP 为 `default-src 'none'; script-src 'self'`，没有 inline、eval 或 wasm 编译例外。无 UI 截图验收，本任务验收物是机器输出。

### 吞吐方法与结果

机器 Apple M4，macOS arm64；Playwright 1.64.1；原型 Vite 8.3.5。MB 为十进制 1,000,000 字节。每条密文明文按 **65519** 分块，密文最多 **65535**；1 MB 16 块、10 MB 153 块。每个量级预热一次，再测 5 次，取中位数；所有样本保存在 JSON。只测 seal 的分块循环、密文分配与 AEAD，排除握手、输入分配、网络、解密、应用帧头和 base64。未保留全部密文，避免把累计内存混入结果。

| 运行时 | 1 MB 中位 ms | 10 MB 中位 ms | 10 MB 折算约 MB/s |
|---|---:|---:|---:|
| Node 24 | 3.413 | 35.111 | 285 |
| Chromium | 3.6 | 35.3 | 283 |
| WebKit | 4 | 41 | 244 |

WebKit 时钟分辨率使结果以整毫秒呈现。这只是粗测：不据此承诺 iPhone 吞吐，也不证明 10 MB 同步加密不会阻塞 UI。第 3 期需按块调度和背压；若真实 UI 出现长任务，再评估 Worker，首版不要为此增加未经验证的复杂架构。

`noise-c.wasm` 的附加证据在 `evidence/wasm-vectors.log`：Node／Chromium／WebKit 各 2 条向量通过。说明它可作为独立实现互操作参考，否决理由是维护与集成成本，而不是算法不兼容。

## 5. 文件与重跑

所有下列命令在仓库根执行第一条 cd 后运行；不会使用或修改 workspace 的依赖。clone 的 SHA 见 `evidence/source-commits.json`，保留原 clone 可复现本次输入。

```bash
cd tmp/hosted-pwa-relay/work/hpr-noise
pnpm install --ignore-workspace --frozen-lockfile
pnpm exec playwright install chromium webkit
mise exec node@24 -- node prepare.mjs
mise exec node@24 -- node build.mjs > evidence/build.log 2>&1
mise exec node@24 -- node run-node.mjs > evidence/node.json
mise exec node@24 -- node run-browsers.mjs > evidence/browsers.log 2>&1
```

`prepare.mjs` 重取两份 clone 的向量，并复制三个上游文件；不会覆盖 `transport.ts`、`suite.ts` 或 `guard-tests.ts`。当前独立 `package.json`／`pnpm-lock.yaml` 已锁定所有实验依赖。`finalize-prototype.mjs` 是本次编辑脚本，不属于重跑入口，不要重复执行它。

最终输出关键值原样为：`vectorPass: 2`、`behaviorPass: 17`、`guardPass: 8`、`totalPass: 27`。浏览器日志打印前三项与性能，完整 JSON 另含总计。详细测试名称和错误字符串都在每端 JSON。上述脚本测试失败会非零退出。

其他证据复现：

```bash
mise exec node@24 -- node inspect-candidates.mjs > evidence/candidates-build.log 2>&1
mise exec node@24 -- node candidate-smoke.mjs > evidence/candidates-smoke.json 2>&1
mise exec node@24 -- node candidate-nonce.cjs > evidence/noise-handshake-nonce.json
mise exec node@24 -- node run-wasm.mjs > evidence/wasm-vectors.log 2>&1
```

`inspect-candidates.mjs` 会重新查询 npm 当前元数据，未来可能改变；做历史核对先读现存 JSON。浏览器与临时 HTTP server 都在 finally 里关闭。已运行 `mac-dev-cleanup --only browser --min-age 2`，输出 `nothing to clean`，记录在 `evidence/cleanup.log`。未启动 dev/live、模拟器或真实 Agent。

## 6. 给第 3 期 spec 的输入

### 对外接口与生命周期

建议对外只暴露窄接口，不提供算法协商、不导出原始 CipherState，也不给生产调用者注入 nonce／ephemeral 的能力：

```ts
interface NkInitiator {
  start(): Uint8Array; // 发送第一条空 payload 的 NK 消息，只允许一次
  finish(reply: Uint8Array): SecureTransport; // 验证 responder 后才能拿到运输层
  destroy(): void;
}
interface NkResponder {
  accept(first: Uint8Array): {
    reply: Uint8Array;
    transport: SecureTransport;
  };
  destroy(): void;
}
interface SecureTransport {
  seal(plaintext: Uint8Array): Uint8Array;
  open(ciphertext: Uint8Array): Uint8Array;
  close(): void;
}
```

构造参数：initiator 接受已固定的 32 字节 responder static public key；responder 接受静态 keypair 或私钥副本；两端接受固定版本的 prologue。prologue 应绑定 Vibench 隧道协议标识／版本，具体字节由 spec 定稿后冻结并写测试。必要时只读导出 handshake hash 作 channel binding，不提前导出密钥。

包装器是连接边界，集中捕获原语失败并销毁状态；底层计算函数保持简单、不吞错误。错误码建议区分 `INVALID_STATE`、`INVALID_LENGTH`、`HANDSHAKE_FAILED`、`AUTHENTICATION_FAILED`、`NONCE_EXHAUSTED`、`CLOSED`；不通过错误文本携带密钥、明文或凭据。上层负责关 WebSocket、取消请求和 UI 提示，固定公钥保持不变。

两个 handshake payload 在产品 API 中固定为空，因此每条裸 NK 握手为 **32 字节 ephemeral + 16 字节 tag = 48 字节**。测试内部仍可用任意 payload 和固定 ephemeral 跑标准向量。浏览器收到第二条并完成验证前绝不发送登录凭据；主机发出第二条并不代表浏览器已登录。

**NK 不认证浏览器，也不阻止第一条握手本身被重放。** 这一点已有规范和实测支持。不要对外承诺“任何握手重放都报错”；保护的是完整握手后的运输层序列与应用权限。新的 responder ephemeral 使旧运输密文不能在新连接使用；不得复用 ephemeral 或旧 transport 恢复连接。

### 分块、顺序、流式与取消

- 每条裸 Noise 密文最多 65535，运输明文最多 65519。应用帧头若长 H，单条数据片段最多 `65519 - H`；本任务不规定 H 或应用消息格式。
- 加密层接收有界 Uint8Array；HTTP 响应、SSE 推送、Range 内容、二进制文件在上层按流增量提供。不能用 `arrayBuffer()` 把整个大文件预读完再切片。重组大小、并行流数量、排队字节数须有上限。
- WebSocket 保留消息边界时，可由上层让一条 WS binary message 对应一条 Noise message；若合并多条，应用层必须另定义 framing 并严格解析。外层 relay 元信息不算入 Noise 的 65535，但传输层仍要限制整帧大小。
- 两方向各一个隐式递增 nonce。对同方向的 seal 与入队／send 必须一起串行化，不能并发 await 之后把密文发送顺序颠倒；接收也按线上顺序处理。不要暴露 `setNonce` 来“容忍”乱序。
- 取消某条 HTTP 请求后仍需按序认证该连接上的后续密文，才能判断属于哪个流；不能按取消标记跳过整个 Noise record、使下一个 nonce 错位。取消信令的格式归应用层 spec。
- 已经 seal 后如发送失败或送达未知，关闭该通道，重新握手；不能回退 nonce、跳过该 record 继续用旧状态。写操作的结果未知继续遵循 PRD，不自动重发。
- 认证失败立即同时销毁收发状态，终止该连接承载的流；重连生成全新 ephemeral，不重新信任中转传来的主机公钥。

### nonce 与 rekey

nonce 用 bigint，合法运输计数 `0 … 2^64-2`，`2^64-1` 保留给 REKEY，达到该值后的加／解密必须报错并销毁会话，不允许回绕。至少测试 2³² 边界（防本次发现的实现错误）、2⁵³ 边界（防 Number 精度误用）、末尾两次操作；本原型已测 2³² 与末尾，2⁵³ 和负数测试留给生产 API 的内部单测。

首版不实现在线 rekey：Noise §11.3 把是否、何时 rekey 留给应用，并不强制。需要密钥轮换或 nonce 耗尽就关闭后重新握手；对连续运行的时间／字节预算可由 spec 另定，不在此编造一个“规范强制阈值”。rekey 不重置 nonce，也不能代替新握手来挽救耗尽；断线后不恢复旧密钥。生产 API 不导出未实现的 rekey 方法。

### 实施验收必须有的测试

1. 本次两份上游向量，精确匹配所有密文与 handshake hash；Node、Chromium、WebKit 同一套；保留来源 SHA 和许可。可增加与独立 noise-c.wasm 或 snow 的随机互操作检查，避免双方共享同一 bug。
2. 现有 17 + 8 行为移植为正式用例，并把“原始风险复现”改为生产接口的安全断言。握手错误／超时／断线后的 destroy、禁止重复 start/finish、closed 后不能读写必须新增。
3. 正确／错误静态公钥、prologue 不一致、低阶点、非 32 字节密钥、截短消息、翻转 tag／ephemeral、跨连接重放、反射、乱序；错误后密钥及固定公钥的保留／清理边界。
4. 所有长度边界：运输明文 0/65519/65520、密文 15/16/65535/65536、握手 47/48/49（产品限定空 payload）、应用头扣减、恶意重组长度和内存上限。
5. nonce 2³²、2⁵³、2⁶⁴−2/−1，不复用、不以 Number 计算；失败不前进属于底层规范，但整个产品连接永久失效。
6. 多流并发仍严格保持加密／发送序列；大二进制、Range、取消后的余包、推送与响应交织、背压与送达未知；这部分是第 3 期集成测试，本次没有伪称已覆盖。
7. Vite 构建后的 bundle 在真实浏览器引擎运行；严格 CSP，无 Node polyfill／wasm 例外；第 6 期由用户做 iPhone 主屏幕 App 真机验证与实际性能测试。
8. 独立安全审阅：重点审 400 行状态机、关闭后透传、密钥所有权、首条握手 replay 属性、发送队列与认证授权边界。向量通过不能替代它。

## 7. 交给协调者

采用 noble + 窄 NK 的结论可以进入第 3 期 spec；请同时带入 F1/F2 的生命周期与长度要求，不能仅写“照搬 Paseo”。保留 wasm 为独立互操作参考是可选优化，不建议把未维护的 wasm 作为生产依赖。

本轮没有修改 kb/plans 或共享管理文件，没有提交。发现的是第三方候选／尚未实施的设计风险，不是当前已上线 Vibench 的已知故障，因此未申请加入 kb/known-issues.md。没有执行 VPS、live、系统配置或 iPhone 操作。任务要求的报告、原型和输出均已保留；后续正式实现仍需依照 spec 测试和安全审阅。
