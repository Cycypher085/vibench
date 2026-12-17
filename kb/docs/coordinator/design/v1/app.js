/*
 * Coordinator 工作页 v1（brainstorm-6）。数据和动作都在 CoordModel（shared/model.js），这里只管画和交互。
 * 改数据一律调 M 的动作，M.on(render) 里整块重画；重画时保住滚动位置、草稿和焦点。
 */
(function () {
  'use strict';
  const M = window.CoordModel;
  const D = M.data;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = M.esc;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ── 存在浏览器里的布局 ─────────────────────────────
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem('coord-r6.' + k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem('coord-r6.' + k, JSON.stringify(v));
      } catch (e) {
        /* 存不了就算了，只影响刷新后的布局 */
      }
    },
  };
  const DEF = { lw: 280, rwList: 360, rwDetail: 520 };
  const ui = {
    lw: store.get('lw', DEF.lw),
    rwList: store.get('rwList', DEF.rwList),
    rwDetail: store.get('rwDetail', DEF.rwDetail),
    leftOpen: store.get('leftOpen', true),
    rightOpen: store.get('rightOpen', true),
    theme: store.get('theme', null),
    worker: null,
    expanded: false,
    convoOnly: false,
    pop: null,
    focusQ: null,
    renaming: false,
    secFold: {},
    fold: { archived: true, tasksDone: true, flagsClosed: true, decMore: true },
    sumOpen: false,
    openProc: new Set(),
    drafts: {},
    atts: [],
    watts: [],
    mobile: 'router',
    mention: null,
    stick: false,
    sstick: false,
    noCloseUntil: 0,
  };

  // ── 图标 ───────────────────────────────────────────
  const svg = (inner, size = 18) =>
    `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const I = {
    panelLeft: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>'),
    panelRight: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>'),
    chevDown: svg('<path d="m6 9 6 6 6-6"/>', 14),
    chevRight: svg('<path d="m9 18 6-6-6-6"/>', 14),
    max: svg('<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'),
    min: svg('<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>'),
    x: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    xs: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 12),
    more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>', 16),
    alert: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16h.01"/>', 16),
    slash: svg('<circle cx="12" cy="12" r="9"/><path d="M5.6 18.4 18.4 5.6"/>', 16),
    enter: svg('<path d="M9 10l-5 5 5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>', 16),
    flag: svg('<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>', 15),
    chat: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    check: svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>', 16),
    image: svg(
      '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
      14,
    ),
  };
  // 状态图标：16px，自己画
  const st = (inner, cls) =>
    `<svg class="si ${cls}" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">${inner}</svg>`;
  const RING = '<circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.5"/>';
  const SI = {
    working: st(
      '<circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="28 11.3"/>',
      'c2 spin',
    ),
    waiting_user: st(RING + '<path d="M8 4.25a3.75 3.75 0 0 0 0 7.5z" fill="currentColor"/>', 'amber'),
    waiting_system: st(
      RING + '<path d="M6.6 5.9v4.2M9.4 5.9v4.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
      'c2',
    ),
    idle: st(RING, 'c3'),
    error: st(
      RING +
        '<path d="M8 4.8v3.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11" r=".95" fill="currentColor"/>',
      'red',
    ),
  };
  const TI = {
    todo: (ready) => st(RING, ready ? 'c2' : 'c3'),
    doing: st(RING + '<path d="M8 8V3.75A4.25 4.25 0 0 1 12.25 8z" fill="currentColor"/>', 'c2'),
    submitted: st(RING + '<circle cx="8" cy="8" r="2.75" fill="currentColor"/>', 'green'),
    done: st(
      RING +
        '<path d="m5.4 8.2 1.8 1.8 3.4-3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
      'c3',
    ),
    dropped: st(RING + '<path d="M4 12 12 4" stroke="currentColor" stroke-width="1.5"/>', 'c3'),
  };
  const DOTS = '<span class="dots"><i></i><i></i><i></i></span>';
  const wIcon = (w) => (w.status === 'archived' ? SI.idle : SI[w.state]);
  const tIcon = (t) => (t.status === 'todo' ? TI.todo(M.isReady(t)) : TI[t.status]);

  // ── 文字 ───────────────────────────────────────────
  const nmRef = (n) => `<a href="#" class="ref" data-ref="worker:${n}">${esc(n)}</a>`;
  /** 一段话的 markdown-lite，去掉外面那层 <p> */
  const inl = (s) => {
    const h = M.fmt(s || '');
    return /^<p>/.test(h) && h.indexOf('<p>', 1) < 0 ? h.slice(3, -4) : h;
  };
  const lk = (s) => M.linkify(esc(s || ''));
  /** Router 的回复：Worker 的名字前面带它现在的状态图标（参考图 1） */
  const replyHtml = (text) =>
    M.fmt(text).replace(/<a href="#" class="ref" data-ref="worker:([^"]+)">/g, (m, n) => {
      const w = M.worker(n);
      return `<a href="#" class="ref wref" data-ref="worker:${n}">${w ? wIcon(w) : ''}`;
    });
  const isMobile = () => window.innerWidth < 900;
  const ended = () => D.coordinator.status !== 'open';

  // ── Thread ─────────────────────────────────────────
  const firstSeq = (b) => (b.entry ? b.entry.seq : b.triggers && b.triggers[0] ? b.triggers[0].seq : 0);
  const divider = (text, cls = '', id = '') =>
    `<div class="divider ${cls}"${id ? ` id="${id}"` : ''}><span class="wave"></span><span>${text}</span><span class="wave"></span></div>`;

  function threadHtml() {
    const out = [divider('今天', 'first')];
    let seen = false;
    D.thread.forEach((b) => {
      if (!seen && firstSeq(b) > D.lastSeen.seq) {
        out.push(divider('上次看到这里', 'seen', 'seen'));
        seen = true;
      }
      out.push(blockHtml(b));
    });
    if (D.router.state === 'processing' && !ended())
      out.push(
        `<div class="composing">${DOTS}<span>处理中${D.router.queued ? ` · 还排着 ${D.router.queued} 条` : ''}</span></div>`,
      );
    return out.join('');
  }

  function blockHtml(b) {
    if (b.kind === 'event')
      return ui.convoOnly ? '' : `<div class="blk slim" data-block="${b.id}">${sysLine(b.entry, false)}</div>`;
    if (b.kind === 'direct')
      return `<div class="blk" data-block="${b.id}">${bubble(b.entry, { to: b.entry.to })}</div>`;
    const parts = [];
    (b.triggers || []).forEach((t) => {
      if (t.kind === 'user.message') parts.push(bubble(t, { queued: b.queued }));
      else if (t.kind === 'user.answer') parts.push(bubble(t, { answer: t.question }));
      else if (!ui.convoOnly) parts.push(t.kind === 'worker.turn_end' ? trigLine(t) : sysLine(t, true));
    });
    if (b.reply)
      parts.push(
        `<div class="reply msg" data-seqs="${b.reply.seq}">${replyHtml(b.reply.text)}<span class="at">${b.reply.at}</span></div>`,
      );
    (b.calls || [])
      .filter((c) => c.tool === 'ask_user' && c.question)
      .forEach((c) => parts.push(questionHtml(c.question, 'thread', c.seq)));
    if (!ui.convoOnly) {
      const { disp, rest, allSeqs } = splitCalls(b);
      const subs = disp.map(dispLine);
      if (rest.length) subs.push(actsLine(b, rest, allSeqs));
      if (subs.length) parts.push(`<div class="subs">${subs.join('')}</div>`);
    }
    if (!parts.length) return '';
    return `<div class="blk" data-block="${b.id}">${parts.join('')}</div>`;
  }

  const attChip = (a) =>
    a.url
      ? `<span class="img"><img src="${a.url}" alt="${esc(a.name)}"></span>`
      : `<span>${I.image}${esc(a.name)}</span>`;

  function bubble(t, o = {}) {
    const atts = (t.attachments || []).length ? `<div class="ub-att">${t.attachments.map(attChip).join('')}</div>` : '';
    let note = '';
    if (o.queued) note = '排着';
    else if (o.to) note = `直接发给 ${nmRef(o.to)}`;
    else if (o.answer) note = `回答 <a href="#" class="ref" data-ref="question:${o.answer}">${o.answer}</a>`;
    else if (o.direct) note = '你直接说的';
    const body = t.text && t.text.trim() ? M.fmt(t.text) : '';
    return `<div class="ub-wrap msg${note ? ' noted' : ''}" data-seqs="${t.seq || ''}"${o.entry ? ` data-entry="${o.entry}"` : ''}><div class="ub">${atts}${body}</div>${
      note ? `<div class="ub-note">${note}</div>` : ''
    }<span class="at">${t.at}</span></div>`;
  }

  function trigLine(t) {
    const w = M.worker(t.from);
    const task = w && w.tasks[0];
    return `<div class="faint trig" data-pop="trig:${t.seq}" data-seqs="${t.seq}"><span class="hook"></span><span class="nm">${esc(
      t.from,
    )}</span>${task ? `<span class="id">${task}</span>` : ''}<span class="ex">${esc(M.excerpt(t.text, 90))}</span><span class="fat">${t.at}</span></div>`;
  }

  function sysLine(e, inTurn) {
    const err = e.event === 'error';
    const lead = inTurn ? `<span class="hook"></span>${err ? I.alert : ''}` : err ? I.alert : I.info;
    return `<div class="faint sys${err ? ' err' : ''}" data-pop="sys:${e.seq}" data-seqs="${e.seq}">${lead}<span class="ex">${esc(
      e.text,
    )}</span><span class="fat">${e.at}</span></div>`;
  }

  const DISPATCH = new Set(['open_worker', 'assign_task', 'send_to_worker']);
  function workerIn(text) {
    const names = D.workers.map((w) => w.name).sort((a, b) => b.length - a.length);
    for (const n of names) {
      const re = new RegExp(`(^|[^A-Za-z0-9_-])${n.replace(/-/g, '\\-')}($|[^A-Za-z0-9_-])`);
      if (re.test(text)) return n;
    }
    return null;
  }
  /** 一个 turn 的动作：和某个 Worker 有关的（开、交 Task、发话）每个 Worker 一行；其余的合成一行 */
  function splitCalls(b) {
    const calls = b.calls || [];
    const map = new Map();
    const rest = [];
    calls.forEach((c) => {
      if (c.hidden || c.tool === 'ask_user') return;
      const n = DISPATCH.has(c.tool) ? workerIn(c.text) : null;
      if (!n) {
        rest.push(c);
        return;
      }
      const g = map.get(n) || { name: n, seqs: [] };
      g.seqs.push(c.seq);
      const tm = /T\d+/.exec(c.text);
      if (c.tool === 'assign_task' && tm) g.task = tm[0];
      if (c.tool === 'send_to_worker') {
        const i = c.text.indexOf('：');
        if (i > -1) g.msg = c.text.slice(i + 1);
      }
      map.set(n, g);
    });
    return { disp: Array.from(map.values()), rest, allSeqs: calls.map((c) => c.seq) };
  }

  function dispLine(g) {
    const w = M.worker(g.name);
    const t = g.task && M.task(g.task);
    const what = t
      ? `<span class="id">${t.id}</span>${esc(t.title)}`
      : esc((g.msg || (w && w.purpose) || '').replace(/`/g, ''));
    const live = w && w.status === 'active' && w.state === 'working' && !ended();
    const tail = live ? DOTS : w && w.status === 'archived' ? '<span class="tail">已归档</span>' : '';
    const sel = ui.rightOpen && ui.worker === g.name ? ' sel' : '';
    return `<div class="faint disp${sel}" data-worker-open="${g.name}" data-seqs="${g.seqs.join(' ')}"><span class="elbow"></span><span class="nm">${esc(
      g.name,
    )}</span><span class="ex">${what}</span>${tail}</div>`;
  }

  function actsLine(b, rest, allSeqs) {
    return `<div class="faint acts" data-pop="acts:${b.id}" data-seqs="${allSeqs.join(' ')}"><span class="elbow"></span><span class="ex">${esc(
      rest.map((c) => c.text).join('，'),
    )}</span><span class="fat">${rest[0].at}</span></div>`;
  }

  // ── 答题卡 ─────────────────────────────────────────
  function questionHtml(qid, where, callSeq) {
    const q = M.question(qid);
    if (!q) return '';
    const seqAttr = callSeq ? ` data-seqs="${callSeq}"` : '';
    if (q.status === 'answered') {
      const o = q.options.find((x) => x.key === q.answer);
      const ans = o ? `${o.key}：${o.label}` : q.answer;
      return `<div class="qdone ok msg" data-pop="qa:${qid}"${seqAttr} id="q-${qid}-${where}">${I.check}<span><span class="id">${qid}</span> 你选了 ${esc(
        ans,
      )}</span></div>`;
    }
    if (q.status === 'cancelled')
      return `<div class="qdone cancelled" data-pop="qa:${qid}"${seqAttr} id="q-${qid}-${where}">${I.slash}<span><span class="id">${qid}</span> 已取消：${esc(
        q.cancelReason || '',
      )}</span></div>`;
    const opts = q.options
      .map(
        (o) =>
          `<button class="opt" data-act="answer" data-q="${qid}" data-key="${o.key}"><span class="key">${o.key}</span><span><span class="o-label">${esc(
            o.label,
          )}</span>${q.recommend === o.key ? '<span class="rec">建议</span>' : ''}<span class="o-desc">${lk(
            o.desc,
          )}</span></span><span class="ent">${I.enter}</span></button>`,
      )
      .join('');
    const hook =
      where === 'thread'
        ? `<div class="faint" data-worker-open="${q.worker}"><span class="hook"></span><span class="ex">替 <span class="nm">${esc(
            q.worker,
          )}</span> 问</span></div>`
        : '';
    const card = `<div class="qcard${ui.focusQ === qid && where === 'thread' ? ' focus' : ''}${ended() ? ' off' : ''}" id="q-${qid}-${where}" tabindex="-1"${seqAttr}>
      <div class="q-title">${esc(q.question)}</div>
      <div class="q-impact">${lk(q.impact)}</div>
      <div class="q-opts">${opts}</div>
      <div class="q-own"><textarea id="qin-${qid}-${where}" rows="1" placeholder="或者自己写…" data-q="${qid}" aria-label="自己写回答"></textarea></div>
      <div class="q-foot"><span class="q-sugg">建议 ${lk(q.suggestion)}</span>${
        where === 'thread' ? `<button class="q-view" data-worker-open="${q.worker}">看 ${esc(q.worker)}</button>` : ''
      }</div>
    </div>`;
    return `<div class="qwrap">${hook}${card}</div>`;
  }

  function asksHtml() {
    const qs = M.openQuestions();
    if (!qs.length || ended()) return '';
    const rows = qs
      .slice(0, 3)
      .map(
        (q) =>
          `<button class="ask" data-act="ask" data-q="${q.id}">${SI.waiting_user}<span class="ask-t"><span class="w">${esc(
            q.worker,
          )} 问：</span>${esc(q.question)}</span><span class="ask-tm">${M.ago(q.at)}</span></button>`,
      );
    if (qs.length > 3)
      rows.push(`<button class="ask more" data-act="ask" data-q="${qs[3].id}">还有 ${qs.length - 3} 个</button>`);
    return `<div class="asks">${rows.join('')}</div>`;
  }

  // ── 左栏 ───────────────────────────────────────────
  function sec(key, title, n, body, meta) {
    return `<section class="sec${ui.secFold[key] ? ' folded' : ''}" data-sec="${key}"><button class="sec-h" data-act="fold-sec" data-key="${key}"><span>${title}</span>${
      n != null ? `<span class="n">· ${n}</span>` : ''
    }${I.chevDown}${meta ? `<span class="sec-meta">${meta}</span>` : ''}</button><div class="sec-b">${body}</div></section>`;
  }
  const foldRow = (key, label) =>
    `<button class="foldrow${ui.fold[key] ? '' : ' open'}" data-act="fold" data-key="${key}">${label}${I.chevRight}</button>`;

  function leftHtml() {
    const s = D.status;
    const out = [
      sec(
        'status',
        'Status',
        null,
        `<div class="st"><div class="st-goal">${inl(s.goal)}</div><div class="st-sum${ui.sumOpen ? '' : ' clamp'}" data-act="sum">${inl(
          s.summary,
        )}</div><div class="st-next"><span class="lbl">下一步</span>${inl(s.next)}</div></div>`,
        `${s.updatedAt} 更新`,
      ),
    ];
    const open = M.openFlags()
      .slice()
      .sort((a, b) => (b.blocking ? 1 : 0) - (a.blocking ? 1 : 0));
    const closed = D.flags.filter((f) => f.status !== 'open');
    if (open.length || closed.length) {
      let body = `<div class="rows">${open.map(flagRow).join('')}</div>`;
      if (closed.length) {
        body += foldRow('flagsClosed', `已关闭 ${closed.length}`);
        if (!ui.fold.flagsClosed) body += `<div class="rows">${closed.map(flagRow).join('')}</div>`;
      }
      out.push(sec('flags', 'Flags', open.length, body));
    }
    out.push(sec('tasks', 'Tasks', D.tasks.filter((t) => !['done', 'dropped'].includes(t.status)).length, tasksHtml()));
    if (D.decisions.length) {
      const first = D.decisions.slice(0, 3);
      const more = D.decisions.slice(3);
      let body = `<div class="rows">${first.map(decRow).join('')}</div>`;
      if (more.length) {
        body += foldRow('decMore', `还有 ${more.length} 条`);
        if (!ui.fold.decMore) body += `<div class="rows">${more.map(decRow).join('')}</div>`;
      }
      out.push(sec('decisions', 'Decisions', D.decisions.length, body));
    }
    return out.join('');
  }

  function flagRow(f) {
    const blocking = f.status === 'open' && f.blocking;
    return `<div class="row" data-pop="flag:${f.id}" id="L-${f.id}"><span class="ico${blocking ? ' amber' : ''}">${I.flag}</span><div class="main"><div class="t1${
      f.status !== 'open' ? ' c3' : ''
    }"><span class="id">${f.id}</span>${esc(f.title)}</div><div class="t2">${
      blocking ? '<span class="amber">挡着工作</span> · ' : ''
    }${f.status === 'open' ? lk(f.impact) : lk(f.now)}</div></div><span class="tm">${M.agoShort(f.at)}</span></div>`;
  }

  function taskRow(t, o = {}) {
    const blk = M.blockingFor(t.id)[0];
    const ws = M.activeWorkersOf(t);
    const cls = ['row', o.child ? 'child' : '', o.parent ? 'parent' : '', o.last ? 'last' : ''].join(' ');
    const lead = blk ? `<span class="amber">被 ${blk.id} 挡住</span> · ` : '';
    const who = ws.length ? ` · ${ws.map(nmRef).join('、')}` : '';
    return `<div class="${cls}" data-pop="task:${t.id}" id="L-${t.id}"><span class="ico">${tIcon(t)}</span><div class="main"><div class="t1"><span class="id">${
      t.id
    }</span>${esc(t.title)}</div><div class="t2">${lead}${inl(t.note)}${who}</div></div><span class="tm">${M.agoShort(t.since)}</span></div>`;
  }

  function tasksHtml() {
    const fin = (t) => t.status === 'done' || t.status === 'dropped';
    const tree = M.taskTree();
    const active = tree.filter(({ task }) => !fin(task));
    const done = tree.filter(({ task }) => fin(task));
    const rows = active.map(({ task, depth }, i) => {
      const next = active[i + 1];
      const sibs = active.filter((x) => x.task.parent === task.parent);
      return taskRow(task, {
        child: depth > 0,
        parent: !!(next && next.task.parent === task.id),
        last: depth > 0 && sibs[sibs.length - 1].task === task,
      });
    });
    let body = `<div class="rows">${rows.join('')}</div>`;
    if (done.length) {
      body += foldRow('tasksDone', `已完成 ${done.length}`);
      if (!ui.fold.tasksDone) body += `<div class="rows">${done.map(({ task }) => taskRow(task)).join('')}</div>`;
    }
    return body;
  }

  function decRow(d) {
    return `<div class="row noico" data-pop="dec:${d.id}" id="L-${d.id}"><div class="main"><div class="t1"><span class="id">${d.id}</span>${inl(
      d.choice,
    )}</div><div class="t2">${lk(d.why)}</div></div><span class="tm hov">${d.by === 'user' ? '你定的' : 'Agent 定的'}</span></div>`;
  }

  // ── 右栏：Workers ──────────────────────────────────
  const GROUPS = [
    ['waiting_user', '等你回答'],
    ['error', '出错'],
    ['working', '工作中'],
    ['waiting_system', '等系统'],
    ['idle', '空闲'],
  ];

  function listHtml() {
    const act = M.sortedActive();
    const out = GROUPS.map(([s, label]) => {
      const ws = act.filter((w) => w.state === s);
      return ws.length ? grp('g-' + s, label, ws.length, ws.map(workerRow).join(''), ui.secFold['g-' + s]) : '';
    });
    const arch = M.archivedWorkers();
    if (arch.length)
      out.push(grp('archived', '已归档', arch.length, arch.map(workerRow).join(''), ui.fold.archived, 'fold'));
    return out.join('');
  }
  const grp = (key, label, n, body, folded, act = 'fold-sec') =>
    `<section class="sec grp${folded ? ' folded' : ''}"><button class="sec-h" data-act="${act}" data-key="${key}"><span>${label}</span><span class="n">· ${n}</span>${I.chevDown}</button><div class="sec-b rows">${body}</div></section>`;

  function workerLine2(w) {
    const q = M.questionFor(w.name);
    if (q) return esc(q.question);
    if (w.status === 'archived') return esc(w.purpose);
    if (w.state === 'waiting_system') return esc(w.reason || w.purpose);
    if (w.state === 'error') return esc(w.error || w.purpose);
    const t = w.tasks.map(M.task).find(Boolean);
    return t && t.note ? inl(t.note) : esc(w.purpose);
  }

  function workerRow(w) {
    const arch = w.status === 'archived';
    const tasks = arch ? [] : w.tasks.map(M.task).filter(Boolean);
    const head = `<div class="row w${tasks.length ? ' parent' : ''}${ui.worker === w.name ? ' sel' : ''}" data-worker-open="${w.name}" id="W-${
      w.name
    }"><span class="ico">${wIcon(w)}</span><div class="main"><div class="t1"><span class="nm">${esc(w.name)}</span>${
      w.role ? `<span class="role">${w.role}</span>` : ''
    }</div><div class="t2">${w.stalled ? '<span class="amber">停滞</span> · ' : ''}${workerLine2(w)}</div></div><span class="tm${
      w.stalled ? ' amber' : ''
    }">${arch ? '' : M.agoShort(w.since)}</span></div>`;
    const kids = tasks
      .map(
        (t, i) =>
          `<div class="row child kid${i === tasks.length - 1 ? ' last' : ''}" data-act="goto" data-ref="task:${t.id}"><span class="ico">${tIcon(
            t,
          )}</span><div class="main"><div class="t1"><span class="id">${t.id}</span>${esc(t.title)}</div></div><span></span></div>`,
      )
      .join('');
    return head + kids;
  }

  function detailHtml(w) {
    const arch = w.status === 'archived';
    const tasks = w.tasks.map(M.task).filter(Boolean);
    const word = arch ? '已归档' : M.STATE[w.state].zh;
    const dur = arch ? (w.archivedAt ? `${w.archivedAt} 归档` : '') : M.ago(w.since);
    let state = `${wIcon(w)}<span>${word}${dur ? ' · ' + dur : ''}</span>`;
    if (w.stalled) state += '<span class="amber">停滞</span>';
    if (!arch && w.state === 'waiting_system' && w.reason) state += `<span class="c3">${esc(w.reason)}</span>`;
    const taskRows = tasks.length
      ? `<div class="wd-tasks rows">${tasks
          .map(
            (t) =>
              `<div class="row kid" data-act="goto" data-ref="task:${t.id}"><span class="ico">${tIcon(t)}</span><div class="main"><div class="t1"><span class="id">${
                t.id
              }</span>${esc(t.title)}</div></div><span class="tm">${t.status}</span></div>`,
          )
          .join('')}</div>`
      : '';
    const note = w.cacheExpired
      ? `<div class="wd-note">${I.info}<span>缓存已过期，下一条输入会开第 ${w.session + 1} 条 session</span></div>`
      : '';
    const items = (D.sessions[w.name] || []).map((it, i) => itemHtml(it, i, w)).join('');
    const tail =
      !arch && w.state === 'working' && !ended()
        ? `<div class="composing" style="padding-top:2px">${DOTS}<span>工作中</span></div>`
        : '';
    return `<div class="wd-name">${esc(w.name)}${w.role ? `<span class="role">${w.role}</span>` : ''}</div>
      <div class="wd-state">${state}</div>
      <div class="wd-purpose">${lk(w.purpose)}</div>
      ${taskRows}${note}
      ${divider('今天')}
      <div class="sitems">${items}${tail}</div>`;
  }

  function itemHtml(it, i, w) {
    switch (it.kind) {
      case 'input':
      case 'direct':
        return bubble(it, { direct: it.from === 'user' || it.kind === 'direct', entry: it.entry });
      case 'process': {
        const id = `${w.name}:${i}`;
        const open = ui.openProc.has(id);
        return `<div><div class="proc${open ? ' open' : ''}" data-act="proc" data-id="${id}">${I.chevRight}<span>${esc(
          it.summary,
        )}</span></div>${open ? `<div class="steps">${it.steps.map((s) => `<div>${esc(s)}</div>`).join('')}</div>` : ''}</div>`;
      }
      case 'reply':
        return `<div class="reply msg" data-entry="${it.entry || ''}">${M.fmt(it.text)}<span class="at">${it.at}${
          it.entry ? `<a href="#" data-act="in-thread" data-entry="${it.entry}">在 Thread 里看</a>` : ''
        }</span></div>`;
      case 'question':
        return questionHtml(it.question, 's');
      case 'divider':
        return divider(esc(it.text));
      case 'system':
        return `<div class="ssys">${I.info}<span>${esc(it.text)}</span></div>`;
      case 'error':
        return `<div class="serr">${I.alert}<div><div>${esc(it.text)}</div>${it.raw ? `<div class="raw">${esc(it.raw)}</div>` : ''}</div></div>`;
      case 'live':
        return w.state === 'working' ? `<div class="live">${esc(it.text)}</div>` : '';
      default:
        return it.text ? `<div class="ssys">${esc(it.text)}</div>` : '';
    }
  }

  // ── 头部 ───────────────────────────────────────────
  function titleBtn() {
    if (ui.renaming) return `<input class="title-edit" value="${esc(D.coordinator.title)}" aria-label="改名">`;
    return `<button class="title-btn" data-act="menu"><span class="tt">${esc(D.coordinator.title)}</span>${
      ended() ? '<span class="ended-tag">已 end</span>' : ''
    }${I.chevDown}</button>`;
  }
  function routerState() {
    if (ended()) return '';
    const r = D.router;
    if (r.state === 'processing')
      return `<span class="rstate">处理中${r.queued ? ` · 还排着 ${r.queued} 条` : ''}</span>`;
    if (r.state === 'waiting_system') return '<span class="rstate">在等额度</span>';
    if (r.state === 'error') return '<span class="rstate red">出错，正在重送</span>';
    return '';
  }
  function renderHeads(w) {
    $('#leftHead').innerHTML =
      `${titleBtn()}<span class="grow"></span><button class="ib hide-m" data-act="collapse-left" title="收起左栏">${I.panelLeft}</button>`;
    const act = M.activeWorkers();
    const dot = ui.rightOpen
      ? ''
      : act.some((x) => x.state === 'waiting_user')
        ? '<span class="dot amber"></span>'
        : act.some((x) => x.state === 'error')
          ? '<span class="dot red"></span>'
          : '';
    $('#centerHead').innerHTML = `${
      ui.leftOpen ? '' : `<button class="ib hide-m" data-act="open-left" title="展开左栏">${I.panelLeft}</button>`
    }${!ui.leftOpen || isMobile() ? titleBtn() : ''}${routerState()}<span class="grow"></span><button class="ib${
      ui.convoOnly ? ' on' : ''
    }" data-act="convo" title="只看对话">${I.chat}</button><button class="ib hide-m${ui.rightOpen ? ' on' : ''}" data-act="toggle-right" title="Workers">${
      I.panelRight
    }${dot}</button>`;
    $('#rhList').innerHTML = `<span class="rh-t">Workers</span><span class="grow"></span>${
      ui.expanded
        ? ''
        : `<button class="ib hide-m" data-act="expand" title="放大">${I.max}</button><button class="ib hide-m" data-act="close-right" title="收起">${I.x}</button>`
    }`;
    if (!w) {
      $('#rhDetail').innerHTML = '';
      return;
    }
    const more = `<button class="ib" data-pop="wk:${w.name}" title="详情">${I.more}</button>`;
    $('#rhDetail').innerHTML = ui.expanded
      ? `<div class="bc"><span class="cur">${esc(w.name)}</span></div><span class="grow"></span>${more}<button class="ib" data-act="expand" title="收回">${I.min}</button>`
      : `<div class="bc"><button data-act="back">Workers</button><span class="sep">›</span><span class="cur">${esc(
          w.name,
        )}</span></div><span class="grow"></span>${more}<button class="ib hide-m" data-act="expand" title="放大">${I.max}</button><button class="ib hide-m" data-act="close-right" title="收起">${
          I.x
        }</button>`;
  }

  // ── 浮出卡片 ───────────────────────────────────────
  const pop = $('#pop');
  function findEntry(seq) {
    for (const b of D.thread) {
      for (const t of b.triggers || []) if (t.seq === seq) return t;
      if (b.entry && b.entry.seq === seq) return b.entry;
    }
    return null;
  }
  const kv = (rows) =>
    `<dl class="pop-kv">${rows
      .filter((r) => r && r[1])
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
      .join('')}</dl>`;
  const inThread = (seq) =>
    seq
      ? `<div class="pop-f"><a href="#" class="lnk" data-act="in-thread" data-entry="${seq}">在 Thread 里看</a></div>`
      : '';
  const refs = (ids) => ids.map((x) => M.linkify(esc(x))).join('、');

  function popHtml(key) {
    const i = key.indexOf(':');
    const type = key.slice(0, i);
    const id = key.slice(i + 1);
    if (type === 'trig') {
      const e = findEntry(+id);
      if (!e) return '';
      const w = M.worker(e.from);
      const task = w && w.tasks[0];
      return `<div class="pop-h"><span class="nm">${esc(e.from)}</span>${task ? `<span>${task}</span>` : ''}<span>${e.at}</span></div><div class="pop-b">${M.fmt(
        e.text,
      )}</div><div class="pop-f"><a href="#" class="lnk" data-act="open-session" data-worker="${e.from}" data-entry="${e.seq}">打开 session 并定位</a></div>`;
    }
    if (type === 'sys') {
      const e = findEntry(+id);
      return e
        ? `<div class="pop-h"><span>系统</span><span>${e.at}</span></div><div class="pop-b">${lk(e.text)}</div>`
        : '';
    }
    if (type === 'acts') {
      const b = D.thread.find((x) => x.id === id);
      if (!b) return '';
      const rows = (b.calls || [])
        .filter((c) => !c.hidden)
        .map((c) => `<span class="tm">${c.at}</span><span>${lk(c.text)}</span>`)
        .join('');
      return `<div class="pop-h"><span>Router 这一轮的动作</span></div><div class="pop-acts">${rows}</div>`;
    }
    if (type === 'task') {
      const t = M.task(id);
      if (!t) return '';
      const blk = M.blockingFor(t.id);
      return `<div class="pop-h"><span>${t.id}</span><span>${t.status}</span><span>${M.ago(t.since)}</span>${
        t.status === 'todo' && M.isReady(t) ? '<span>ready</span>' : ''
      }</div><div class="pop-t">${esc(t.title)}</div><div class="pop-b c2">${M.fmt(t.desc)}</div>${kv([
        ['现状', inl(t.note)],
        ['交给', t.workers.length ? t.workers.map(nmRef).join('、') : '<span class="c3">还没交给谁</span>'],
        ['依赖', t.depends.length ? refs(t.depends) : ''],
        ['挡着它', blk.length ? blk.map((f) => `${M.linkify(f.id)} ${esc(f.title)}`).join('<br>') : ''],
        ['上一级', t.parent ? refs([t.parent]) : ''],
      ])}${inThread(t.entry)}`;
    }
    if (type === 'flag') {
      const f = M.flag(id);
      if (!f) return '';
      return `<div class="pop-h"><span>${f.id}</span>${
        f.status === 'open' && f.blocking ? '<span class="amber">挡着工作</span>' : `<span>${f.status}</span>`
      }<span>${f.at}</span></div><div class="pop-t">${esc(f.title)}</div>${kv([
        ['影响', lk(f.impact)],
        ['现在', lk(f.now)],
        ['关联', refs(f.links)],
      ])}${inThread(f.entry)}`;
    }
    if (type === 'dec') {
      const d = M.decision(id);
      if (!d) return '';
      return `<div class="pop-h"><span>${d.id}</span><span>${d.by === 'user' ? '你定的' : 'Agent 定的'}</span><span>${d.at}</span></div><div class="pop-t">${inl(
        d.choice,
      )}</div>${kv([
        ['为什么', lk(d.why)],
        ['关联', refs(d.links)],
      ])}${inThread(d.entry)}`;
    }
    if (type === 'qa') {
      const q = M.question(id);
      if (!q) return '';
      const chosen = q.status === 'answered' ? String(q.answer).slice(0, 1) : '';
      const opts = q.options
        .map(
          (o) =>
            `<div class="${o.key === chosen ? 'on' : ''}">${o.key}　${esc(o.label)}${o.key === chosen ? '　← 你选的' : ''}</div>`,
        )
        .join('');
      return `<div class="pop-h"><span>${q.id}</span><span>替 <span class="nm">${esc(q.worker)}</span> 问</span><span>${q.at}</span></div><div class="pop-t">${esc(
        q.question,
      )}</div><div class="pop-b c2">${lk(q.impact)}</div><div class="pop-opts">${opts}</div>${
        q.status === 'cancelled'
          ? kv([['取消', lk(q.cancelReason)]])
          : q.answeredAt
            ? kv([['回答', `${esc(q.answer)} · ${q.answeredAt}`]])
            : ''
      }`;
    }
    if (type === 'wk') {
      const w = M.worker(id);
      if (!w) return '';
      return `${kv([
        ['Agent', esc(w.agent)],
        ['Model', esc(w.model)],
        ['Context', `${Math.round(w.context * 100)}%`],
        ['目录', `${esc(w.dir)}${w.worktree ? '<span class="c3">　worktree</span>' : ''}`],
        ['Session', `第 ${w.session} 条`],
      ])}${
        w.role === 'leader' && !ended()
          ? `<div class="pop-f"><button class="lnk" data-act="switch" data-who="${w.name}">换一条 session</button></div>`
          : ''
      }`;
    }
    return '';
  }

  function openPop(key, anchor) {
    closePop();
    const html = popHtml(key);
    if (!html) return;
    ui.pop = key;
    pop.innerHTML = html;
    pop.hidden = false;
    anchor.classList.add('popped');
    placePop(anchor);
  }
  function closePop() {
    ui.pop = null;
    pop.hidden = true;
    $$('.popped').forEach((e) => e.classList.remove('popped'));
  }
  function placePop(anchor) {
    const r = anchor.getBoundingClientRect();
    const inLeft = !!anchor.closest('#left');
    const inHead = !!anchor.closest('.head');
    pop.style.left = '0px';
    pop.style.top = '0px';
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let x;
    let y;
    if (inLeft && !inHead && !isMobile()) {
      x = r.right + 14;
      y = r.top - 8;
    } else if (inHead) {
      x = r.right - pw;
      y = r.bottom + 6;
    } else {
      x = r.left;
      y = r.bottom + 6;
    }
    x = clamp(x, 12, window.innerWidth - pw - 12);
    if (y + ph > window.innerHeight - 12) y = inLeft ? window.innerHeight - ph - 12 : r.top - ph - 6;
    pop.style.left = `${x}px`;
    pop.style.top = `${Math.max(12, y)}px`;
  }

  // ── 菜单（title ⌄，唯一的菜单）─────────────────────
  const menu = $('#menu');
  function menuHtml() {
    const c = D.coordinator;
    const r = D.router;
    const seg = [
      ['light', '浅色'],
      ['dark', '深色'],
      ['system', '跟随系统'],
    ]
      .map(
        ([v, l]) =>
          `<button class="${(ui.theme || 'system') === v ? 'on' : ''}" data-act="theme" data-v="${v}">${l}</button>`,
      )
      .join('');
    return `<button class="mi" data-act="rename">改名</button>
      <button class="mi" data-act="switch" data-who="router"${ended() ? ' disabled' : ''}>换 Router 的 session</button>
      ${ended() ? '<button class="mi" data-act="reopen">Reopen</button>' : '<button class="mi" data-act="end">End</button>'}
      <div class="msep"></div>
      <div class="minfo">${esc(c.project)} · ${esc(c.device)} · ${esc(c.dir)}<br>Router：${esc(r.agent)} · ${esc(r.model)} · 第 ${r.session} 条 session · context ${Math.round(
        r.context * 100,
      )}%</div>
      <div class="mi" style="cursor:default;background:none">主题<span class="seg">${seg}</span></div>
      <button class="mi" data-act="reset-layout">重置布局</button>
      <button class="mi" disabled>回到 Coordinator 首页</button>`;
  }
  function openMenu(anchor) {
    closePop();
    menu.innerHTML = menuHtml();
    menu.hidden = false;
    menu.dataset.anchor = anchor.closest('#left') ? 'left' : 'center';
    const r = anchor.getBoundingClientRect();
    menu.style.left = `${clamp(r.left, 12, window.innerWidth - menu.offsetWidth - 12)}px`;
    menu.style.top = `${r.bottom + 6}px`;
  }
  const closeMenu = () => {
    menu.hidden = true;
  };
  function confirmEnd() {
    const n = M.workingCount();
    menu.innerHTML = `<div class="confirm"><p>End 这个 Coordinator？${
      n ? `还有 ${n} 个 Worker 在工作，会被停下。` : '之后可以 reopen。'
    }</p><div class="btns"><button class="btn plain" data-act="menu-close">取消</button><button class="btn solid" data-act="end-confirm">End</button></div></div>`;
  }

  // ── 提示条 ─────────────────────────────────────────
  let toastT = 0;
  function toast(text) {
    const t = $('#toast');
    t.innerHTML = `${I.info}<span>${esc(text)}</span><button class="ib" data-act="toast-x" title="关掉">${I.xs}</button>`;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), 4200);
  }

  // ── 布局 ───────────────────────────────────────────
  const app = $('#app');
  function layout() {
    app.classList.toggle('expanded', ui.expanded && !isMobile());
    app.dataset.m = ui.mobile;
    if (isMobile()) {
      app.style.gridTemplateColumns = '';
      ['#left', '#right'].forEach((s) => ($(s).hidden = false));
      $$('.split').forEach((s) => (s.hidden = true));
      return;
    }
    $('#left').hidden = !ui.leftOpen;
    $('[data-split="left"]').hidden = !ui.leftOpen;
    $('#right').hidden = !ui.rightOpen;
    $('[data-split="right"]').hidden = !ui.rightOpen;
    const W = app.clientWidth;
    let lw = ui.leftOpen ? ui.lw : 0;
    let rw = ui.rightOpen ? (ui.worker ? ui.rwDetail : ui.rwList) : 0;
    let over = lw + rw + (ui.leftOpen ? 1 : 0) + (ui.rightOpen ? 1 : 0) + 480 - W;
    if (over > 0 && rw) {
      const d = Math.min(over, rw - 300);
      rw -= d;
      over -= d;
    }
    if (over > 0 && lw) lw -= Math.min(over, lw - 220);
    app.style.gridTemplateColumns = `${lw}px ${ui.leftOpen ? 1 : 0}px minmax(0, 1fr) ${ui.rightOpen ? 1 : 0}px ${rw}px`;
  }
  const saveLayout = () => ['lw', 'rwList', 'rwDetail', 'leftOpen', 'rightOpen'].forEach((k) => store.set(k, ui[k]));

  $$('.split').forEach((sp) => {
    sp.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      sp.classList.add('drag');
      document.body.classList.add('dragging');
      const which = sp.dataset.split;
      const move = (ev) => {
        if (which === 'left') ui.lw = clamp(ev.clientX, 220, 400);
        else {
          const v = clamp(window.innerWidth - ev.clientX, 300, 760);
          if (ui.worker) ui.rwDetail = v;
          else ui.rwList = v;
        }
        layout();
      };
      const up = () => {
        sp.classList.remove('drag');
        document.body.classList.remove('dragging');
        sp.removeEventListener('pointermove', move);
        saveLayout();
      };
      sp.addEventListener('pointermove', move);
      sp.addEventListener('pointerup', up, { once: true });
      sp.addEventListener('pointercancel', up, { once: true });
    });
    sp.addEventListener('dblclick', () => {
      if (sp.dataset.split === 'left') ui.lw = DEF.lw;
      else if (ui.worker) ui.rwDetail = DEF.rwDetail;
      else ui.rwList = DEF.rwList;
      layout();
      saveLayout();
    });
  });
  window.addEventListener('resize', () => {
    layout();
    if (ui.pop) closePop();
  });

  // ── 重画 ───────────────────────────────────────────
  let lastW = null;
  function render() {
    const ts = $('#threadScroll');
    const tBottom = ts.scrollHeight - ts.scrollTop - ts.clientHeight < 60;
    const tTop = ts.scrollTop;
    const lb = $('#leftBody');
    const lTop = lb.scrollTop;
    const wl = $('#wkList');
    const wlTop = wl.scrollTop;
    const ss = $('#wkScroll');
    const sBottom = ss.scrollHeight - ss.scrollTop - ss.clientHeight < 60;
    const sTop = ss.scrollTop;
    const ae = document.activeElement;
    const aeId = ae && ae.id && /^qin-/.test(ae.id) ? ae.id : null;

    const w = M.worker(ui.worker);
    renderHeads(w);
    lb.innerHTML = leftHtml();
    $('#thread').innerHTML = threadHtml();
    $('#asks').innerHTML = asksHtml();
    wl.innerHTML = listHtml();
    $('#right').classList.toggle('detail', !!w);
    $('#session').innerHTML = w ? detailHtml(w) : '';
    updateDocks(w);
    layout();

    $$('.q-own textarea').forEach((ta) => {
      if (ui.drafts[ta.id]) ta.value = ui.drafts[ta.id];
    });
    ts.scrollTop = ui.stick || tBottom ? ts.scrollHeight : tTop;
    ui.stick = false;
    lb.scrollTop = lTop;
    wl.scrollTop = wlTop;
    if (w && w.name === lastW) ss.scrollTop = ui.sstick || sBottom ? ss.scrollHeight : sTop;
    else if (w) ss.scrollTop = ss.scrollHeight;
    ui.sstick = false;
    lastW = w ? w.name : null;
    if (aeId) {
      const el = document.getElementById(aeId);
      if (el) el.focus({ preventScroll: true });
    }
    if (ui.pop) {
      const a = $(`[data-pop="${ui.pop}"]`);
      if (a && a.offsetParent) {
        pop.innerHTML = popHtml(ui.pop);
        a.classList.add('popped');
        placePop(a);
      } else closePop();
    }
    $$('#mnav button').forEach((b) => b.classList.toggle('on', b.dataset.pane === ui.mobile));
  }

  function updateDocks(w) {
    const off = ended();
    $('#composer').hidden = off;
    $('#under').hidden = off;
    $('#endedBar').hidden = !off;
    const arch = w && w.status === 'archived';
    $('#wcomp').hidden = !w || off || arch;
    $('#wnote').hidden = !(w && (off || arch));
    $('#wnote').textContent = arch ? '已归档。要再用，告诉 Router' : off ? '这个 Coordinator 已经 end' : '';
    $('#winput').placeholder = w ? `对 ${w.name} 说…` : '';
    $('#wstop').hidden = !(w && w.state === 'working' && !off && !arch);
  }

  // ── 跳转 ───────────────────────────────────────────
  function flash(el) {
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1700);
  }
  function openWorker(name, entry) {
    if (!M.worker(name)) return;
    closePop();
    ui.worker = name;
    ui.rightOpen = true;
    saveLayout();
    if (isMobile()) ui.mobile = 'right';
    render();
    if (entry) {
      const el = $(`#session [data-entry="${entry}"]`);
      if (el) {
        el.scrollIntoView({ block: 'center' });
        flash(el);
      }
    }
    const row = $(`#W-${CSS.escape(name)}`);
    if (row && ui.expanded) row.scrollIntoView({ block: 'nearest' });
  }
  function focusLeft(id) {
    closePop();
    ui.expanded = false;
    ui.leftOpen = true;
    saveLayout();
    if (isMobile()) ui.mobile = 'left';
    const kind = id[0];
    ui.secFold[kind === 'T' ? 'tasks' : kind === 'F' ? 'flags' : 'decisions'] = false;
    if (kind === 'T') {
      const t = M.task(id);
      if (t && (t.status === 'done' || t.status === 'dropped')) ui.fold.tasksDone = false;
    }
    if (kind === 'F') {
      const f = M.flag(id);
      if (f && f.status !== 'open') ui.fold.flagsClosed = false;
    }
    if (kind === 'D' && D.decisions.findIndex((d) => d.id === id) >= 3) ui.fold.decMore = false;
    render();
    const el = $(`#L-${id}`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      flash(el);
    }
  }
  function focusQuestion(qid) {
    closePop();
    ui.expanded = false;
    if (isMobile()) ui.mobile = 'router';
    ui.focusQ = qid;
    render();
    const el = $(`#q-${qid}-thread`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    }
  }
  function jumpEntry(seq, { pop: wantPop = true } = {}) {
    const b = M.blockOfSeq(seq);
    if (!b) return;
    closePop();
    ui.expanded = false;
    if (isMobile()) ui.mobile = 'router';
    render();
    let el = $(`#thread [data-seqs~="${seq}"]`);
    if (!el && ui.convoOnly) {
      ui.convoOnly = false;
      render();
      el = $(`#thread [data-seqs~="${seq}"]`);
    }
    const blk = $(`#thread [data-block="${b.id}"]`);
    if (!wantPop) el = (blk && $('.reply', blk)) || blk;
    el = el || blk;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    if (wantPop && el.dataset.pop) {
      ui.noCloseUntil = performance.now() + 300;
      openPop(el.dataset.pop, el);
    } else flash(el);
  }
  function goRef(ref) {
    const { type, id } = M.parseRef(ref);
    if (type === 'worker') openWorker(id);
    else if (type === 'task' || type === 'flag' || type === 'decision') focusLeft(id);
    else if (type === 'question') focusQuestion(id);
    else if (type === 'entry') jumpEntry(+id);
  }
  function moveWorker(d) {
    const names = $$('#wkList .row.w').map((el) => el.dataset.workerOpen);
    if (!names.length) return;
    const i = names.indexOf(ui.worker);
    openWorker(names[clamp(i + d, 0, names.length - 1)]);
  }

  // ── 输入框 ─────────────────────────────────────────
  const input = $('#input');
  const winput = $('#winput');
  function grow(ta, min, max) {
    ta.style.height = 'auto';
    ta.style.height = `${clamp(ta.scrollHeight, min, max)}px`;
  }
  const wgrow = () => grow(winput, $('#wcomp').classList.contains('open') ? 44 : 22, 176);
  const imeEnter = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;

  function renderAtt() {
    const chip = (a, i, w) =>
      `<span class="chip"${a.url ? ` style="background-image:url(${a.url})"` : ''}>${a.url ? '' : I.image}<button class="rm" data-act="rm-att" data-i="${i}" data-w="${w}" title="去掉">${I.xs}</button></span>`;
    $('#att').innerHTML = ui.atts.map((a, i) => chip(a, i, 0)).join('');
    $('#watt').innerHTML = ui.watts.map((a, i) => chip(a, i, 1)).join('');
  }
  function addFiles(files, list) {
    Array.from(files).forEach((f) => {
      const a = { name: f.name || '粘贴的图片', size: `${Math.max(1, Math.round(f.size / 1024))} KB` };
      if (f.type && f.type.indexOf('image/') === 0) a.url = URL.createObjectURL(f);
      list.push(a);
    });
    renderAtt();
  }
  function wireDrop(box, list) {
    box.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      box.classList.add('drop');
    });
    box.addEventListener('dragleave', () => box.classList.remove('drop'));
    box.addEventListener('drop', (e) => {
      box.classList.remove('drop');
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      addFiles(e.dataTransfer.files, list());
    });
  }
  wireDrop($('#composer'), () => ui.atts);
  wireDrop($('#wcomp'), () => ui.watts);
  input.addEventListener('paste', (e) => {
    const fs = e.clipboardData && e.clipboardData.files;
    if (fs && fs.length) {
      e.preventDefault();
      addFiles(fs, ui.atts);
    }
  });
  winput.addEventListener('paste', (e) => {
    const fs = e.clipboardData && e.clipboardData.files;
    if (fs && fs.length) {
      e.preventDefault();
      addFiles(fs, ui.watts);
      $('#wcomp').classList.add('open');
    }
  });

  function sendRouter() {
    const text = input.value;
    const atts = ui.atts.slice();
    if (!text.trim() && !atts.length) return;
    const m = /^@([A-Za-z0-9_-]+)\s+/.exec(text);
    const target = m && M.worker(m[1]) && M.worker(m[1]).status === 'active' ? m[1] : null;
    ui.stick = true;
    M.send(text, { attachments: atts });
    input.value = '';
    grow(input, 24, 192);
    ui.atts = [];
    renderAtt();
    if (target) toast(`直接发给了 ${target}`);
  }
  function sendWorker() {
    const text = winput.value;
    const atts = ui.watts.slice();
    if (!ui.worker || (!text.trim() && !atts.length)) return;
    ui.sstick = true;
    M.send(text, { to: ui.worker, attachments: atts });
    winput.value = '';
    ui.watts = [];
    renderAtt();
    wgrow();
  }

  // @名字 的候选
  const mention = $('#mention');
  function updateMention() {
    const before = input.value.slice(0, input.selectionStart);
    const m = /(^|\s)@([A-Za-z0-9_-]*)$/.exec(before);
    if (!m) return hideMention();
    const q = m[2].toLowerCase();
    const list = M.sortedActive().filter((w) => w.name.toLowerCase().indexOf(q) === 0);
    if (!list.length) return hideMention();
    ui.mention = { start: before.length - m[2].length - 1, list: list.map((w) => w.name), i: 0 };
    renderMention();
  }
  function renderMention() {
    if (!ui.mention) return;
    mention.innerHTML = ui.mention.list
      .map((n, i) => {
        const w = M.worker(n);
        return `<button class="${i === ui.mention.i ? 'on' : ''}" data-act="pick" data-name="${n}">${wIcon(w)}<span>${esc(n)}</span><span class="role">${
          w.role || ''
        }</span></button>`;
      })
      .join('');
    mention.hidden = false;
  }
  function hideMention() {
    ui.mention = null;
    mention.hidden = true;
  }
  function pickMention(name) {
    if (!ui.mention) return;
    const v = input.value;
    const caret = input.selectionStart;
    const s = ui.mention.start;
    input.value = `${v.slice(0, s)}@${name} ${v.slice(caret)}`;
    const p = s + name.length + 2;
    input.setSelectionRange(p, p);
    hideMention();
    input.focus();
  }

  input.addEventListener('input', () => {
    grow(input, 24, 192);
    updateMention();
  });
  input.addEventListener('blur', () => setTimeout(hideMention, 150));
  input.addEventListener('keydown', (e) => {
    if (ui.mention) {
      const n = ui.mention.list.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        ui.mention.i = (ui.mention.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        renderMention();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        e.preventDefault();
        pickMention(ui.mention.list[ui.mention.i]);
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        hideMention();
        return;
      }
    }
    if (imeEnter(e)) {
      e.preventDefault();
      sendRouter();
    }
  });
  winput.addEventListener('focus', () => {
    $('#wcomp').classList.add('open');
    wgrow();
  });
  winput.addEventListener('blur', () => {
    if (!winput.value.trim() && !ui.watts.length) {
      $('#wcomp').classList.remove('open');
      wgrow();
    }
  });
  winput.addEventListener('input', wgrow);
  winput.addEventListener('keydown', (e) => {
    if (imeEnter(e)) {
      e.preventDefault();
      sendWorker();
    }
  });

  // ── 事件 ───────────────────────────────────────────
  function applyTheme() {
    const r = document.documentElement;
    if (!ui.theme) return;
    if (ui.theme === 'system') r.removeAttribute('data-theme');
    else r.setAttribute('data-theme', ui.theme);
  }

  function act(name, el) {
    const d = el.dataset;
    switch (name) {
      case 'fold-sec':
        ui.secFold[d.key] = !ui.secFold[d.key];
        return render();
      case 'fold':
        ui.fold[d.key] = !ui.fold[d.key];
        return render();
      case 'sum':
        ui.sumOpen = !ui.sumOpen;
        return render();
      case 'menu':
        return menu.hidden ? openMenu(el) : closeMenu();
      case 'menu-close':
        return closeMenu();
      case 'collapse-left':
        ui.leftOpen = false;
        saveLayout();
        return render();
      case 'open-left':
        ui.leftOpen = true;
        saveLayout();
        return render();
      case 'toggle-right':
        ui.rightOpen = !ui.rightOpen;
        saveLayout();
        return render();
      case 'close-right':
        ui.rightOpen = false;
        ui.expanded = false;
        saveLayout();
        return render();
      case 'expand':
        ui.expanded = !ui.expanded;
        if (ui.expanded && !ui.worker) {
          const first = M.sortedActive()[0];
          ui.worker = first ? first.name : null;
        }
        closePop();
        return render();
      case 'back':
        ui.worker = null;
        closePop();
        return render();
      case 'convo':
        ui.convoOnly = !ui.convoOnly;
        closePop();
        return render();
      case 'answer': {
        const card = el.closest('.qcard');
        const ta = card && $('textarea', card);
        const text = ta ? ta.value : '';
        if (ta) delete ui.drafts[ta.id];
        $$(`[id^="qin-${d.q}-"]`).forEach((t) => delete ui.drafts[t.id]);
        ui.focusQ = null;
        return M.answer(d.q, { option: d.key, text });
      }
      case 'ask':
        return focusQuestion(d.q);
      case 'goto':
        return goRef(d.ref);
      case 'open-session':
        return openWorker(d.worker, d.entry);
      case 'in-thread':
        closePop();
        return jumpEntry(+d.entry, { pop: !el.closest('#session') });
      case 'switch':
        closeMenu();
        closePop();
        M.switchSession(d.who);
        return toast(d.who === 'router' ? 'Router 换了一条 session，从简报接上' : `${d.who} 换了一条 session`);
      case 'rename': {
        closeMenu();
        ui.renaming = true;
        render();
        const inp = $$('.title-edit').find((x) => x.offsetParent);
        if (inp) {
          inp.focus();
          inp.select();
        }
        return;
      }
      case 'end':
        return confirmEnd();
      case 'end-confirm':
        closeMenu();
        return M.end();
      case 'reopen':
        closeMenu();
        return M.reopen();
      case 'theme':
        ui.theme = d.v;
        store.set('theme', ui.theme);
        applyTheme();
        menu.innerHTML = menuHtml();
        return;
      case 'reset-layout':
        Object.assign(ui, DEF, { leftOpen: true, rightOpen: true, expanded: false });
        saveLayout();
        closeMenu();
        return render();
      case 'proc':
        if (ui.openProc.has(d.id)) ui.openProc.delete(d.id);
        else ui.openProc.add(d.id);
        return render();
      case 'stop':
        return M.interrupt(ui.worker);
      case 'toast-x':
        $('#toast').hidden = true;
        return;
      case 'rm-att':
        (d.w === '1' ? ui.watts : ui.atts).splice(+d.i, 1);
        return renderAtt();
      case 'mpane':
        ui.mobile = d.pane;
        closePop();
        return render();
      case 'pick':
        return pickMention(d.name);
      default:
    }
  }

  document.addEventListener('mousedown', (e) => {
    // 选候选时别让输入框先失焦
    if (e.target.closest('#mention')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    const t = e.target;
    const a = t.closest('a.ref');
    if (a) {
      e.preventDefault();
      closePop();
      closeMenu();
      return goRef(a.dataset.ref);
    }
    const ac = t.closest('[data-act]');
    if (ac && !ac.disabled) {
      e.preventDefault();
      if (!ac.closest('#menu') && ac.dataset.act !== 'menu') closeMenu();
      return act(ac.dataset.act, ac);
    }
    const wo = t.closest('[data-worker-open]');
    if (wo) {
      closeMenu();
      return openWorker(wo.dataset.workerOpen);
    }
    const tp = t.closest('[data-pop]');
    if (tp) {
      closeMenu();
      if (ui.pop === tp.dataset.pop) return closePop();
      return openPop(tp.dataset.pop, tp);
    }
    if (!t.closest('#pop')) closePop();
    if (!t.closest('#menu')) closeMenu();
    if (ui.focusQ && !t.closest('.qcard')) {
      ui.focusQ = null;
      $$('.qcard.focus').forEach((c) => c.classList.remove('focus'));
    }
  });
  document.addEventListener('input', (e) => {
    const ta = e.target;
    if (ta.matches && ta.matches('.q-own textarea')) {
      ui.drafts[ta.id] = ta.value;
      grow(ta, 40, 160);
    }
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.classList && t.classList.contains('title-edit')) {
      if (e.key === 'Enter' && !e.isComposing) {
        ui.renaming = false;
        M.rename(t.value);
        render();
      } else if (e.key === 'Escape') {
        ui.renaming = false;
        render();
      }
      return;
    }
    if (t.matches && t.matches('.q-own textarea') && imeEnter(e)) {
      e.preventDefault();
      if (!t.value.trim()) return;
      delete ui.drafts[t.id];
      ui.focusQ = null;
      return M.answer(t.dataset.q, { text: t.value });
    }
    if (e.key === 'Escape') {
      if (ui.pop) return closePop();
      if (!menu.hidden) return closeMenu();
      if (ui.expanded) {
        ui.expanded = false;
        return render();
      }
      if (ui.focusQ) {
        ui.focusQ = null;
        return render();
      }
      return;
    }
    const typing = /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
    if (ui.expanded && !typing && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      moveWorker(e.key === 'ArrowDown' ? 1 : -1);
    }
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.classList && e.target.classList.contains('title-edit') && ui.renaming) {
      setTimeout(() => {
        if (ui.renaming) {
          ui.renaming = false;
          render();
        }
      }, 0);
    }
  });
  document.addEventListener(
    'scroll',
    (e) => {
      if (!ui.pop || performance.now() < ui.noCloseUntil) return;
      if (e.target === pop || (e.target.closest && e.target.closest('#pop'))) return;
      closePop();
    },
    true,
  );

  // ── 启动 ───────────────────────────────────────────
  applyTheme();
  M.on(() => render());
  render();
  const seen = $('#seen');
  if (seen) $('#threadScroll').scrollTop = Math.max(0, seen.offsetTop - 12);
})();
