import { it } from '@vibench/test-kit';
import { runEngine } from './engine.ts';

/**
 * Where the device engine answers differently on purpose from the old session module (第 6 期 B8b「允许的差别」).
 * Since B9 only the device engine is left (runEngine() is always 'device'): the list stays as the record of what
 * changed and why, and a case still names its difference through byEngine / deviceOnly (issue-on-sessions.md:「只剩新路，
 * 期望值不改，名单留作文档」).
 */
const ALLOWED_DIFFERENCES = {
  'resume-without-text': {
    decision: '决定 24',
    what: '不带 text 的 resume 仍是 409 session_not_running：会话包没有「只启动」',
  },
  'detached-answer-message': {
    decision: '决定 21 C-2',
    what: '进程不在时回答提问改发消息，权限请求在入口先查 running，否则 409 session_not_running',
  },
  'stop-ack-later': {
    decision: 'spec「和现在不同的行为」第 5 条',
    what: '发出去的命令等设备回来自动做：超时改为返回 200、读作发送中，不再 504',
  },
  'restart-lost-twice': {
    decision: 'spec「和现在不同的行为」第 7 条',
    what: '设备自己发现进程没了并恢复，进程自己退出时自动恢复一次',
  },
  'claude-halt-resumes': {
    decision: 'spec「和现在不同的行为」第 4 条',
    what: 'Claude 暂停解除后在工作时被停掉的会话自己回来',
  },
  'compact-refuses-input': {
    decision: 'spec「和现在不同的行为」第 3 条',
    what: '手动压缩时发消息、回答、发回 plan 得 409 session_compacting',
  },
  'queued-idle-release': { decision: 'spec「看得到的小差别」I13', what: '排队中的 Issue 的空闲会话满时限也释放' },
  'unknown-delivery-no-toast': {
    decision: 'spec「看得到的小差别」',
    what: '送达情况未知只标在时间线的消息上，发送接口返回时还不知道',
  },
  'plan-version-later': {
    decision: 'spec「看得到的小差别」I8',
    what: 'plan 请求出现的一瞬间还没有版本号，下一次推送补上',
  },
  'stop-waits-for-end': {
    decision: '决定 25(a)；spec「Server 一侧的写法」先停再开（第 523 行）、时限表第 841 行',
    what: '先停再开里停不下来（设备一直重发停止）：等满时限后 409 issue_busy、什么都不改，不再回设备的停止错误',
  },
  'remove-while-offline': {
    decision: '决定 25(a)；spec I31、「Server 一侧的写法」删除会话（第 828 行「设备不在线就不等」）',
    what: '设备不在线时删除活着的会话不再拒绝 dispatcher_offline：业务行照删，sessions.forget 等设备回来，设备上停掉进程',
  },
  'policy-back-push-later': {
    decision: '决定 25(a)；审阅组 6 B8（spec 问题 2「policy」）',
    what: '删掉后面的会话、前一条又成了主会话：它的 policy 经设备改回，那条会话的 session.updated 在删除的推送之后另外到',
  },
  'legacy-rows-only': {
    decision: '决定 25(c)',
    what: '只能直接写旧表造出的旧会话（切换完成后规划会话失效、会话说明之前的会话、未知的 Agent 配置、claudeRuntime 为 null、开会话之后改写的 systemAppend、只含 errorText 的旧结束条目、旧表里发送中的条目和 Server 启动时的收尾）：新会话不会有这种状态，旧会话只读',
  },
  'late-codex-plan': {
    decision: '决定 25(g)',
    what: '会话停了之后才到的 Codex turn/completed 不再合成 plan 请求：少一个作废的版本，业务和请求一样不恢复',
  },
  'late-events-no-activity': {
    decision: '决定 25(g)',
    what: '已结束 Issue 的进程停掉之后送来的事件只进时间线，不再记 error、session_interrupted 动态（旧传输才有这个场景）',
  },
  'reopen-requests-pending': {
    decision: '决定 25(f)',
    what: '已结束 Issue 的会话里还在等的提问、权限请求读作 cancelled（不写库）：重新打开 Issue 后又读回 pending，旧路是永久 cancelled',
  },
  'start-fails-at-exit': {
    decision: '决定 25(b)',
    what: '进程在启动答复之前退出：设备当场判启动失败（中间态就是 failed），旧路先读作已结束、等失败的答复再改；之后的答复补上错误，最终一样',
  },
  'released-queue-admission': { decision: '决定 22 B-3', what: '重启后接力等设备连上再做，不在连接之前误停原会话' },
  'merge-settlement-after-connect': { decision: '决定 22 B-6', what: '重启后合并结算等设备连上、看新的 git 观测' },
  'events-on-device': {
    decision: 'spec I22（原生事件以后只在设备上）',
    what: 'Issue 的会话不走旧的事件传输：Server 不存原生事件、不按事件回 ack、不给坏事件占位，welcome 不列它们的 ackedSeq；这些只对旧传输的会话',
  },
  'compacting-before-receipt': {
    decision: 'spec「看得到的小差别」I35',
    what: '设备收下压缩就读作压缩中：压缩命令已经发出、进程还没回执的那一段也算，不再等回执',
  },
  'compact-refusal-later': {
    decision: 'spec 时限表「压缩」一行（I17）',
    what: '压缩命令到了进程那里才被拒或等不到回执：接口已经返回 200（压缩中），之后会话照旧没在压缩，不另外提示',
  },
  'worktree-missing-start-once': {
    decision: '决定 26(A)',
    what: 'Dispatcher 重启时 worktree 目录已丢失：设备照 policy 自己恢复，先向丢失的目录发一次 start，得到 path_not_found 之后才和旧路一样要你恢复',
  },
  'start-resent-after-restart': {
    decision: '决定 26(C)',
    what: '启动没有得到 started 就遇上 Dispatcher 重启（claude 没报告过会话 ID；或启动落在 Dispatcher 退出期间）：设备在新的进程上把启动再发一次（全新的，不带 resume，第一条消息照旧），会话仍是启动中；旧路读作已中断、不自动恢复，退出期间的启动按恢复来',
  },
  'permission-entry-not-running': {
    decision: '决定 21 C-2',
    what: '会话不在运行时决定权限请求：新路在入口先答 409 session_not_running，旧路先看请求（进程重启过的答 request_not_pending）',
  },
  'answer-message-item': {
    decision: 'spec 时限表「回答提问、决定权限、发回 plan」一行（I17）',
    what: '回答改发消息时，那条输入的条目出现就返回 200；之后进程拒收这条消息，请求仍等着、填的内容保留，可以再回答',
  },
  'gone-request-as-message': {
    decision: '决定 26（spec I9：请求归会话包，原生答复和备用的那句话由设备决定用哪个）',
    what: '进程手里已经没有这个 plan 请求时，发回批注改发消息：版本记为已发回、请求经消息回答，不再 409 request_not_found、留草稿',
  },
  'message-at-item': {
    decision: 'spec 时限表「发消息」一行（I17）',
    what: '发消息在这条输入的条目出现时就返回 201，条目还是 pending；送到之后推送变成 delivered',
  },
  'pending-input-pushed': {
    decision: 'spec「接口」Session.pendingInputs（issue-on-sessions.md 第 659、677 行，I17）',
    what: '发出的消息在设备取走之前先作为 pendingInputs 推送一次，会话那时还没在工作',
  },
  'interrupt-idle-no-line': {
    decision: '决定 28 D1',
    what: '空闲时打断：设备不发打断命令、时间线不写 interrupt 条目（打断的活动照记）；旧路照样写条目、发命令',
  },
  'usage-continue-by-device': {
    decision: '决定 29；B0 对照表 G3-173、G3-181（不补：新路有意改）；spec I12',
    what: '额度到点的继续由设备自己做，Server 不再检查：没有「Dispatcher 太久没心跳就跳过这一轮」，自动继续前也没有 Server 的 Agent 预检（旧路预检不过就留着等待、下一轮再试；设备直接启动，不可用就是恢复失败）',
  },
  'compact-during-release': {
    decision: '决定 28 D2',
    what: '空闲释放正在进行时点压缩：回 409 session_not_idle，释放做完可以再点；旧路等释放做完、恢复之后再压缩',
  },

  'released-reads-stopped': {
    decision: 'spec「接口」Session 的字段表 endReason 一行（issue-on-sessions.md 第 712 行）',
    what: '释放时 Dispatcher 已经没有这个进程：设备照样把会话记成 released 结束，endReason 读作 stopped；旧路转暂停连接、endReason 留着 null',
  },
  'late-ended-after-gone': {
    decision: '决定 29（D6 带来的）',
    what: '进程对输入答 session_not_found、会话按记录丢了记成中断之后，同一个进程迟到的 session.ended 只进时间线：会话仍读作已中断（可恢复）；旧路读成已结束',
  },
  'halt-refusal-requeues': {
    decision: '决定 29（第 4、5 期已有的设计）',
    what: 'Claude 暂停时进程以 claude_halted 拒收在途的消息：消息留在队列、发送返回 201，暂停解除后发出；旧路 409 claude_halted、消息标失败',
  },
  'release-stop-stays-out': {
    decision: '决定 29（原先借用 stop-ack-later）',
    what: '空闲释放发出的停止不会超时撤回：设备一直等进程停下，进程的结束就是释放；旧路 30 秒没答复就撤回释放的标记（KI-128），之后晚到的 stopped 按停止处理',
  },
  'background-message-kept': {
    decision: '决定 29（原先借用 stop-ack-later）',
    what: '后台任务超时的那句话确定没送到（Dispatcher 不在线、Claude 已暂停）：设备把话留着，记录和时间线那一行已经写下，送得出去时再发、再停任务；旧路撤回、下一次检查再来，最终一样',
  },
  'auto-resume-no-precheck': {
    decision: '决定 29',
    what: '设备自己做的自动恢复没有 Server 一侧的 Agent 预检：Claude 没登录时先起进程、之后才出错（Codex 握手时就拒）；旧路先经 agent.inspect，不可用就不起进程',
  },
  'interrupt-error-no-detail': {
    decision: '决定 29',
    what: '进程拒绝打断时返回的错误只有 code 和 message：internal_error 之外的错误码少了 detail，状态码相同',
  },
  'execute-source-unreachable': {
    decision: '决定 22 B-8（private archive: 2026-12-10-rl-p6-b0-invariants.md 附录 B，旧路缺陷）',
    what: '执行 plan 不再要求交 plan 的会话能恢复或设备够得着：规划会话进程没了又不能恢复时照样开出执行会话（旧路 409 session_not_running），设备不在线时先按主会话在工作等别的条件拒绝（旧路先 503 dispatcher_offline）',
  },
  'withdrawn-question-clears': {
    decision: '决定 30；spec 问题 2 Issue 反应表 request_closed（重算关注）、settled（没有关注才判）两行',
    what: '回合中提问被撤回：关注当场清掉（旧路留着 question 到回合结束），回合安定后照样是 turn_end，开始等的时间从这时算起，不沿用提问的时间',
  },
  'input-in-flight-not-settled': {
    decision: '决定 30；spec「在工作和安静下来」（发出没有结果的输入算在工作）、Issue 一侧挂在 input_delivered 上（issue-on-sessions.md 第 547 行）',
    what: '消息发出、回执未到时回合结束：会话不算安定，不立 turn_end（旧路立了、回执到时不清）；消息送到后照常由它的回合结束再立',
  },
  'settled-keeps-attention': {
    decision: '决定 30；spec 问题 2 Issue 反应表 settled 一行（是主会话、没有关注才 afterIdleTurn）',
    what: '还有关注时又结束了一个回合（没有回合开始清掉它）：不重判，关注的 reportId 留着上一份回报；旧路每次回合结束都重判，同样原因只把 reportId 换成 null',
  },
  'follow-up-refused-starts': {
    decision: '决定 30；审阅组 6 B9 第 2 点',
    what: '接力的预检被拒（没登录）时仍向设备发一次开会话，设备上启动失败；之后的失败会话、Issue 出错、原会话停下和旧路一样。旧路不发 start，直接记一条失败的接力会话',
  },
  'plan-request-updates': {
    decision: '决定 30',
    what: '发回 plan 时先推 issue.item.updated。设备同步回答在途和已回答的条目，以及 Server 处理 request_closed 时，都会推 session.item.updated',
  },
  'background-task-keeps-turn-end': {
    decision: '决定 30',
    what: '安静的会话又有了后台任务：回合结束的关注留到下一个回合开始（设备没有这个事件）；旧路当场清掉。后台任务都在回合内开始，回合结束时还有任务不会 settle，场景少见',
  },
  'follow-up-waits-for-claude': {
    decision: '决定 30；审阅组 6 B9 第 1 点',
    what: 'Claude 暂停时接力不开，主会话也不停，解除后自动补开；旧路落一条失败的接力会话、Issue 出错',
  },
  'idle-release-covers-reporter': {
    decision: 'rl-p6-fix8 自定（C 类缺口，审阅组 7 rev8）',
    what: '设备的空闲释放不分会话角色，Reporter 和旁支会话的进程空闲满时限也释放；旧路只释放主会话。Reporter 有 5 分钟时限（重启后重新计）、成败取消都会停掉它，满 60 分钟还在的只有停止丢了的残留',
  },
  'interrupt-one-time-limit': {
    decision: 'rl-p6-fix8 自定（rev8 红例）',
    what: '打断在一个命令时限里没得到设备回执就返回当前视图（打断照旧在设备上进行）；旧路先等回执、再等回合结束，各占一个时限',
  },
} as const satisfies Record<string, { decision: string; what: string }>;

export type DifferenceId = keyof typeof ALLOWED_DIFFERENCES;

/** The expected value of the run's engine. */
export function byEngine<T>(_id: DifferenceId, values: { legacy: T; device: T }): T {
  return values[runEngine()];
}

/** A case about what only the new way does: skipped in a legacy run. */
export const deviceOnly = (_id: DifferenceId) => it.runIf(runEngine() === 'device');
