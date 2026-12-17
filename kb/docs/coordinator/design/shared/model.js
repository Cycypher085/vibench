/*
 * CoordModel：三版共用的数据和模拟。页面只管画和布局，改数据一律调这里的动作，
 * 然后在 M.on(render) 里重画。时间是假的：现在固定从 15:40 起，每过一分钟真实时间加一分钟。
 */
(function () {
  const D = JSON.parse(JSON.stringify(window.COORD_DATA));
  const listeners = [];
  const M = { data: D };

  // ── 时间 ────────────────────────────────────────────────
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const start = Date.now();
  M.nowMin = () => toMin(D.now) + Math.floor((Date.now() - start) / 60000);
  M.now = () => fromMin(M.nowMin());
  M.toMin = toMin;
  /** 从 hhmm 到现在多久，写成「39 分」「1 小时 48 分」 */
  M.ago = (hhmm) => M.dur(M.nowMin() - toMin(hhmm));
  M.dur = (mins) => {
    if (mins < 1) return '刚刚';
    if (mins < 60) return `${mins} 分`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  };
  /** 紧凑写法：39m、1h48m（给表格和窄的地方） */
  M.agoShort = (hhmm) => {
    const mins = M.nowMin() - toMin(hhmm);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}m`;
  };

  // ── 查找 ────────────────────────────────────────────────
  M.worker = (name) => D.workers.find((w) => w.name === name);
  M.task = (id) => D.tasks.find((t) => t.id === id);
  M.flag = (id) => D.flags.find((f) => f.id === id);
  M.decision = (id) => D.decisions.find((d) => d.id === id);
  M.question = (id) => D.questions.find((q) => q.id === id);
  M.activeWorkers = () => D.workers.filter((w) => w.status === 'active');
  M.archivedWorkers = () => D.workers.filter((w) => w.status === 'archived');
  M.openQuestions = () => D.questions.filter((q) => q.status === 'open');
  M.openFlags = () => D.flags.filter((f) => f.status === 'open');
  M.blockingFlags = () => D.flags.filter((f) => f.status === 'open' && f.blocking);
  M.questionFor = (name) => D.questions.find((q) => q.status === 'open' && q.worker === name);

  /** 需要用户注意的排前面：等用户、出错、停滞，然后工作中、等系统、空闲 */
  M.attentionRank = (w) => {
    if (w.state === 'waiting_user') return 0;
    if (w.state === 'error') return 1;
    if (w.stalled) return 2;
    if (w.state === 'working') return 3;
    if (w.state === 'waiting_system') return 4;
    return 5;
  };
  M.sortedActive = () =>
    M.activeWorkers()
      .slice()
      .sort((a, b) => M.attentionRank(a) - M.attentionRank(b) || toMin(a.since) - toMin(b.since));

  /** 一个 Worker 给人看的状态：信号槽、灯的样子、写给人的一句 */
  M.STATE = {
    working: { slot: 'work', label: 'working', zh: '工作中', breathe: true },
    waiting_user: { slot: 'ask', label: 'waiting_user', zh: '等你回答' },
    waiting_system: { slot: 'off', label: 'waiting_system', zh: '等系统' },
    idle: { slot: 'white', label: 'idle', zh: '空闲' },
    error: { slot: 'fault', label: 'error', zh: '出错' },
  };
  /** Task status 的信号槽和方块的样子（ring 空心、fill 实心、check 勾、cross 叉） */
  M.TASK_STATUS = {
    todo: { slot: 'grey', mark: 'ring' },
    doing: { slot: 'work', mark: 'fill' },
    submitted: { slot: 'ask', mark: 'fill' },
    done: { slot: 'done', mark: 'check' },
    dropped: { slot: 'grey', mark: 'cross' },
  };
  M.ROLE_ORDER = ['leader', 'design', 'plan', 'execute', 'review', 'verify'];

  M.isReady = (t) =>
    t.status === 'todo' &&
    t.depends.every((id) => {
      const d = M.task(id);
      return d && (d.status === 'submitted' || d.status === 'done');
    });
  M.blockingFor = (taskId) => M.blockingFlags().filter((f) => f.links.includes(taskId));
  M.activeWorkersOf = (t) => t.workers.filter((n) => (M.worker(n) || {}).status === 'active');
  M.children = (id) => D.tasks.filter((t) => t.parent === id);
  /** Tasks 按 parent 成树：[{task, depth}]，done 和 dropped 由页面决定收不收 */
  M.taskTree = () => {
    const out = [];
    const walk = (parent, depth) =>
      D.tasks
        .filter((t) => t.parent === parent)
        .forEach((t) => {
          out.push({ task: t, depth });
          walk(t.id, depth + 1);
        });
    walk(null, 0);
    return out;
  };
  M.taskCounts = () => {
    const c = { todo: 0, doing: 0, submitted: 0, done: 0, dropped: 0 };
    D.tasks.forEach((t) => c[t.status]++);
    return c;
  };
  M.stateCounts = () => {
    const c = { working: 0, waiting_user: 0, waiting_system: 0, idle: 0, error: 0, stalled: 0 };
    M.activeWorkers().forEach((w) => {
      c[w.state]++;
      if (w.stalled) c.stalled++;
    });
    return c;
  };

  // ── 引用 ────────────────────────────────────────────────
  /** data-ref 的写法：task:T3、flag:F1、decision:D2、question:Q2、worker:exec-b、entry:133 */
  M.parseRef = (ref) => {
    const i = ref.indexOf(':');
    return { type: ref.slice(0, i), id: ref.slice(i + 1) };
  };
  M.refOf = (id) => {
    if (/^T\d+$/.test(id)) return `task:${id}`;
    if (/^F\d+$/.test(id)) return `flag:${id}`;
    if (/^D\d+$/.test(id)) return `decision:${id}`;
    if (/^Q\d+$/.test(id)) return `question:${id}`;
    if (/^#\d+$/.test(id)) return `entry:${id.slice(1)}`;
    if (M.worker(id)) return `worker:${id}`;
    return null;
  };
  /** 一条 entry（按 seq）在哪一块 Thread 里 */
  M.blockOfSeq = (seq) =>
    D.thread.find((b) => {
      const seqs = [];
      if (b.entry) seqs.push(b.entry.seq);
      (b.triggers || []).forEach((e) => seqs.push(e.seq));
      (b.calls || []).forEach((c) => seqs.push(c.seq));
      if (b.reply) seqs.push(b.reply.seq);
      return seqs.includes(Number(seq));
    });

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  M.esc = esc;
  const refLink = (label, ref) => `<a href="#" class="ref" data-ref="${ref}">${label}</a>`;
  /** 纯文字里的 T3、F1、D2、Q2、#133、Worker 名字变成可点的引用 */
  M.linkify = (escaped) => {
    const names = D.workers.map((w) => w.name).sort((a, b) => b.length - a.length);
    const nameRe = names.map((n) => n.replace(/[-]/g, '\\-')).join('|');
    const re = new RegExp(`(?<![A-Za-z0-9_\\-/.#])(?:([TFDQ]\\d+)|#(\\d+)|(${nameRe}))(?![A-Za-z0-9_\\-])`, 'g');
    return escaped.replace(re, (m, id, seq, name) => {
      if (id) return refLink(id, M.refOf(id));
      if (seq) return refLink(`#${seq}`, `entry:${seq}`);
      return refLink(name, `worker:${name}`);
    });
  };
  const inline = (s) => {
    // 先把 `代码` 挖出来，代码里不做引用和粗体
    const codes = [];
    let t = esc(s).replace(/`([^`]+)`/g, (m, c) => {
      codes.push(c);
      return `\u0000${codes.length - 1}\u0000`;
    });
    t = M.linkify(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return t.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[i]}</code>`);
  };
  /** markdown-lite → HTML：段落、- 列表、1. 列表、**粗体**、`代码`、引用 */
  M.fmt = (text) => {
    const blocks = text.split(/\n{2,}/);
    return blocks
      .map((b) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^- /.test(l)))
          return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
        if (lines.every((l) => /^\d+\. /.test(l)))
          return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
        return `<p>${lines.map(inline).join('<br>')}</p>`;
      })
      .join('');
  };
  /** 摘录：去掉 markdown 记号的第一句（给 Worker 回复那一行） */
  M.excerpt = (text, max = 60) => {
    const plain = text
      .replace(/\*\*|`/g, '')
      .replace(/\n+/g, ' ')
      .trim();
    const first = plain.split(/(?<=[。！？])/)[0];
    return first.length > max ? first.slice(0, max) + '…' : first;
  };

  // ── 订阅 ────────────────────────────────────────────────
  M.on = (fn) => listeners.push(fn);
  const emit = (change) => listeners.forEach((fn) => fn(change || {}));
  M.emit = emit;

  // ── 模拟的动作 ─────────────────────────────────────────
  let seq = 166;
  const nextSeq = () => seq++;
  let blockN = 100;
  const queue = [];

  const routerTurn = (block, finish, delay = 1500) => {
    const go = () => {
      D.router.state = 'processing';
      block.pending = true;
      block.queued = false;
      D.router.queued = queue.length;
      emit({ type: 'router', block: block.id });
      setTimeout(() => {
        finish(block);
        block.pending = false;
        D.router.state = 'idle';
        emit({ type: 'router-done', block: block.id });
        const next = queue.shift();
        D.router.queued = queue.length;
        if (next) next();
      }, delay);
    };
    if (D.router.state === 'processing') {
      block.queued = true;
      queue.push(go);
      D.router.queued = queue.length;
      emit({ type: 'queued', block: block.id });
    } else go();
  };

  /** 回答一个 Question：选一个 option，或者直接写一段话（text） */
  M.answer = (qid, { option, text }) => {
    const q = M.question(qid);
    if (!q || q.status !== 'open' || D.coordinator.status !== 'open') return;
    const opt = q.options.find((o) => o.key === option);
    const answerText =
      text && text.trim() ? (opt ? `${opt.key}：${opt.label}。${text}` : text) : `${opt.key}：${opt.label}`;
    q.status = 'answered';
    q.answer = answerText;
    q.answeredAt = M.now();
    const block = {
      id: `b${blockN++}`,
      kind: 'turn',
      at: M.now(),
      triggers: [{ seq: nextSeq(), at: M.now(), kind: 'user.answer', from: 'user', question: qid, text: answerText }],
      calls: [],
      reply: null,
    };
    D.thread.push(block);
    const w = M.worker(q.worker);
    (D.sessions[q.worker] || []).push({ kind: 'system', at: M.now(), text: `你回答了 ${qid}，先到 Router` });
    emit({ type: 'answered', question: qid });
    routerTurn(block, (b) => {
      const at = M.now();
      const dId = `D${D.decisions.length + 1}`;
      D.decisions.unshift({
        id: dId,
        choice: qid === 'Q2' ? '中文分词用 FTS5 的 trigram，两个字的词用 LIKE 兜底' : answerText,
        why: qid === 'Q2' ? '先不加依赖；短词太慢再换 jieba' : '用户的回答',
        by: 'user',
        at,
        entry: b.triggers[0].seq,
        links: [qid, q.task].filter(Boolean),
      });
      b.calls.push({ seq: nextSeq(), at, tool: 'record_decision', text: `记了 ${dId}` });
      b.calls.push({ seq: nextSeq(), at, tool: 'send_to_worker', text: `把回答转给了 ${q.worker}` });
      const blocking = D.flags.filter((f) => f.status === 'open' && f.links.includes(qid));
      blocking.forEach((f) => {
        f.status = 'closed';
        f.blocking = false;
        f.closedAt = at;
        f.now = `${qid} 答了（${dId}），${q.worker} 接着做 ${q.task}。`;
        b.calls.push({ seq: nextSeq(), at, tool: 'close_flag', text: `关了 ${f.id}` });
      });
      b.calls.push({ seq: nextSeq(), at, tool: 'write_status', text: '更新了 Status', hidden: true });
      if (w) {
        w.state = 'working';
        w.since = at;
        w.stalled = false;
        delete w.question;
        w.doing = 'Edit apps/server/src/search/query.ts';
        const sess = D.sessions[q.worker] || (D.sessions[q.worker] = []);
        sess.push({
          kind: 'input',
          from: 'router',
          at,
          entry: b.calls[1].seq,
          text: `用户回答了 ${qid}：${answerText}\n\n记成 ${dId}。接着写 ${q.task} 的查询和排序。`,
        });
        sess.push({ kind: 'live', at, text: w.doing });
      }
      const t = M.task(q.task);
      if (t && qid === 'Q2') t.note = `按 ${dId} 在写查询和排序，约 40 分钟`;
      if (qid === 'Q2') {
        D.status.summary = `方案已定（D1）。中文分词按 ${dId}：trigram 加 LIKE 兜底，exec-b 在写 T3 的查询，约 40 分钟。T2 等和 T3 一起 review。Web（T6）和 CLI（T8）在并行；T9 补索引在等额度，16:00 恢复；verify-perf 起不来（F2）。`;
        D.status.next =
          'exec-b 交 T3 → T2、T3 一起交给 review（T4），T7、T10、T11 跟着 ready。把 F2 交给 lead 看启动日志。';
        D.status.updatedAt = at;
      }
      b.reply = {
        seq: nextSeq(),
        at,
        text:
          qid === 'Q2'
            ? `收到，记成 ${dId}：trigram，两个字的词用 LIKE 兜底。\n\n- 回答转给了 exec-b，它接着写 T3 的查询，估计 40 分钟。\n- F1 关了：T3 不再卡着，T4、T7、T10 等 T3 交了就能开。\n- probe-fts5 测出短词的耗时后，我补在 ${dId} 下面；太慢就回来问你要不要换 jieba。`
            : `收到，记成 ${dId}，转给了 ${q.worker}。`,
      };
    });
  };

  /** 对 Router 说，或者 @名字 直接对一个 Worker 说。attachments: [{name,size}] */
  M.send = (raw, { to, attachments } = {}) => {
    if (D.coordinator.status !== 'open') return;
    let text = raw;
    let target = to || 'router';
    const m = /^@([A-Za-z0-9_-]+)\s+/.exec(raw);
    if (!to && m && M.worker(m[1])) {
      target = m[1];
      text = raw.slice(m[0].length);
    }
    if (!text.trim() && !(attachments || []).length) return;
    const at = M.now();
    if (target !== 'router') {
      const w = M.worker(target);
      if (!w || w.status !== 'active') return;
      const entry = { seq: nextSeq(), at, kind: 'user.message', from: 'user', to: target, text, attachments };
      D.thread.push({ id: `b${blockN++}`, kind: 'direct', at, entry });
      const sess = D.sessions[target] || (D.sessions[target] = []);
      sess.push({ kind: 'input', from: 'user', at, entry: entry.seq, text, attachments });
      if (w.state !== 'waiting_system' && w.state !== 'error') {
        w.state = 'working';
        w.since = at;
        w.stalled = false;
        sess.push({ kind: 'live', at, text: '读你的话' });
      }
      emit({ type: 'direct', worker: target });
      return;
    }
    const block = {
      id: `b${blockN++}`,
      kind: 'turn',
      at,
      triggers: [{ seq: nextSeq(), at, kind: 'user.message', from: 'user', text, attachments }],
      calls: [],
      reply: null,
    };
    D.thread.push(block);
    emit({ type: 'sent', block: block.id });
    routerTurn(block, (b) => {
      const t = M.now();
      if (/到哪|进展|怎么样|现在|status|summary/i.test(text)) {
        b.calls.push({ seq: nextSeq(), at: t, tool: 'read_status', text: '读了 Status', hidden: true });
        const qs = M.openQuestions();
        b.reply = {
          seq: nextSeq(),
          at: t,
          text: `${D.status.summary}\n\n${qs.length ? `等你的：${qs.map((q) => `${q.id}（${q.question}）`).join('、')}。` : '现在没有等你的事。'}`,
        };
      } else {
        b.calls.push({ seq: nextSeq(), at: t, tool: 'send_to_worker', text: '把你的原话交给了 lead' });
        b.reply = {
          seq: nextSeq(),
          at: t,
          text: '收到。我把你的原话交给了 lead，让它看要不要拆成 Task；它回复了我再告诉你。',
        };
      }
    });
  };

  /** 打断一个 Worker 正在进行的 turn（急刹车，不经 Router） */
  M.interrupt = (name) => {
    const w = M.worker(name);
    if (!w || w.state !== 'working' || D.coordinator.status !== 'open') return;
    const at = M.now();
    w.state = 'idle';
    w.since = at;
    delete w.doing;
    const sess = D.sessions[name] || [];
    for (let i = sess.length - 1; i >= 0; i--) if (sess[i].kind === 'live') sess.splice(i, 1);
    sess.push({ kind: 'system', at, text: '你打断了这个 turn' });
    const block = {
      id: `b${blockN++}`,
      kind: 'turn',
      at,
      triggers: [
        {
          seq: nextSeq(),
          at,
          kind: 'system.event',
          from: 'system',
          event: 'interrupted',
          text: `你打断了 ${name} 的 turn`,
        },
      ],
      calls: [],
      reply: null,
    };
    D.thread.push(block);
    emit({ type: 'interrupted', worker: name });
    routerTurn(
      block,
      (b) => {
        b.reply = { seq: nextSeq(), at: M.now(), text: `${name} 停下了。要它接着做、换个方向还是归档，告诉我。` };
      },
      1200,
    );
  };

  /** 手动给 Router 或 leader role 的 Worker 换一条 session */
  M.switchSession = (who) => {
    const at = M.now();
    let text;
    if (who === 'router') {
      D.router.session += 1;
      D.router.sessionSince = at;
      D.router.context = 0.04;
      text = `你给 Router 换了一条 session（第 ${D.router.session} 条），从简报接上`;
    } else {
      const w = M.worker(who);
      if (!w) return;
      w.session += 1;
      w.context = 0.05;
      w.cacheExpired = false;
      (D.sessions[who] || []).push({
        kind: 'divider',
        at,
        text: `你换了一条 session（第 ${w.session} 条），从简报接上`,
      });
      text = `你给 ${who} 换了一条 session（第 ${w.session} 条）`;
    }
    D.thread.push({
      id: `b${blockN++}`,
      kind: 'event',
      at,
      entry: { seq: nextSeq(), at, kind: 'system.event', from: 'system', event: 'session_switched', text },
    });
    emit({ type: 'session', who });
  };

  M.rename = (title) => {
    if (!title.trim()) return;
    D.coordinator.title = title.trim();
    emit({ type: 'rename' });
  };

  /** end 和 reopen。end 停下所有在工作的 Worker */
  M.end = () => {
    const at = M.now();
    const stopped = M.activeWorkers().filter((w) => w.state === 'working').length;
    D.coordinator.status = 'ended';
    D.router.state = 'idle';
    D.thread.push({
      id: `b${blockN++}`,
      kind: 'event',
      at,
      entry: {
        seq: nextSeq(),
        at,
        kind: 'system.event',
        from: 'system',
        event: 'ended',
        text: `你 end 了这个 Coordinator，停下了 ${stopped} 个在工作的 Worker`,
      },
    });
    emit({ type: 'ended' });
  };
  M.reopen = () => {
    const at = M.now();
    D.coordinator.status = 'open';
    D.thread.push({
      id: `b${blockN++}`,
      kind: 'event',
      at,
      entry: {
        seq: nextSeq(),
        at,
        kind: 'system.event',
        from: 'system',
        event: 'reopened',
        text: '你 reopen 了这个 Coordinator，session 按需回来',
      },
    });
    emit({ type: 'reopened' });
  };
  M.workingCount = () => M.activeWorkers().filter((w) => w.state === 'working').length;

  // 每分钟重画一次，让「多久了」往前走
  setInterval(() => emit({ type: 'tick' }), 60000);

  window.CoordModel = M;
})();
