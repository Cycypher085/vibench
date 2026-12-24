// 演示的故事（网站加搜索）和产品部件。
// 部件只拼 DOM，类名照 apps/web 的 Coordinator 和 Deck（Storybook 里导出来对过），样子由它们的 CSS 定。
// 对话和记录的文字在 copy.toml，这里用 T('编号') 取；产品界面本身的字（开工、等你处理……）写在这里，跟着产品走。
/** 取一段文字，{词} 用 vars 填。 */
const T = (k, vars = {}) => {
  if (!(k in COPY)) throw new Error(`copy.toml 里没有 ${k}`);
  return COPY[k].replace(/\{(\w+)\}/g, (m, v) => vars[v] ?? m);
};
const K = {};
K.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
K.$ = (s, r = document) => r.querySelector(s);
K.$$ = (s, r = document) => [...r.querySelectorAll(s)];
K.esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
K.wait = (ms) => new Promise((r) => setTimeout(r, K.reduced ? Math.min(ms, 120) : ms));
K.lu = (n, s = 16, c = '') =>
  `<svg class="lucide ${c}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LUCIDE[n]}</svg>`;
K.si = (st, c = '') => `<span class="si si-${st} ${c}"></span>`;
K.ic = (n) => `<span class="ic ic-${n}"></span>`;
/** 演示里产品界面上的日期跟着访客的今天走（D61）：plus 0 是第一天（今天），1 是第二天，由 Date 进位跨月跨年；不带星期几。
    wide：锁屏的写法，数字两边留空格 */
K.md = (plus = 0, wide = false, now = new Date()) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus);
  return wide ? `${d.getMonth() + 1} 月 ${d.getDate()} 日` : `${d.getMonth() + 1}月${d.getDate()}日`;
};

const MARKS = {
  claude: [
    '0 0 256 176',
    'm147.487 0l70.081 175.78H256L185.919 0zM66.183 106.221l23.98-61.774l23.98 61.774zM70.07 0L0 175.78h39.18l14.33-36.914h73.308l14.328 36.914h39.179L110.255 0z',
  ],
  codex: [
    '0 0 256 260',
    'M239.184 106.203a64.72 64.72 0 0 0-5.576-53.103C219.452 28.459 191 15.784 163.213 21.74A65.586 65.586 0 0 0 52.096 45.22a64.72 64.72 0 0 0-43.23 31.36c-14.31 24.602-11.061 55.634 8.033 76.74a64.67 64.67 0 0 0 5.525 53.102c14.174 24.65 42.644 37.324 70.446 31.36a64.72 64.72 0 0 0 48.754 21.744c28.481.025 53.714-18.361 62.414-45.481a64.77 64.77 0 0 0 43.229-31.36c14.137-24.558 10.875-55.423-8.083-76.483m-97.56 136.338a48.4 48.4 0 0 1-31.105-11.255l1.535-.87l51.67-29.825a8.6 8.6 0 0 0 4.247-7.367v-72.85l21.845 12.636c.218.111.37.32.409.563v60.367c-.056 26.818-21.783 48.545-48.601 48.601M37.158 197.93a48.35 48.35 0 0 1-5.781-32.589l1.534.921l51.722 29.826a8.34 8.34 0 0 0 8.441 0l63.181-36.425v25.221a.87.87 0 0 1-.358.665l-52.335 30.184c-23.257 13.398-52.97 5.431-66.404-17.803M23.549 85.38a48.5 48.5 0 0 1 25.58-21.333v61.39a8.29 8.29 0 0 0 4.195 7.316l62.874 36.272l-21.845 12.636a.82.82 0 0 1-.767 0L41.353 151.53c-23.211-13.454-31.171-43.144-17.804-66.405zm179.466 41.695l-63.08-36.63L161.73 77.86a.82.82 0 0 1 .768 0l52.233 30.184a48.6 48.6 0 0 1-7.316 87.635v-61.391a8.54 8.54 0 0 0-4.4-7.213m21.742-32.69l-1.535-.922l-51.619-30.081a8.39 8.39 0 0 0-8.492 0L99.98 99.808V74.587a.72.72 0 0 1 .307-.665l52.233-30.133a48.652 48.652 0 0 1 72.236 50.391zM88.061 139.097l-21.845-12.585a.87.87 0 0 1-.41-.614V65.685a48.652 48.652 0 0 1 79.757-37.346l-1.535.87l-51.67 29.825a8.6 8.6 0 0 0-4.246 7.367zm11.868-25.58L128.067 97.3l28.188 16.218v32.434l-28.086 16.218l-28.188-16.218z',
  ],
  agy: [
    '0 1 24 22.125',
    'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1S6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506c5.192-3.517 4.857-9.714 9.715-9.714s4.522 6.197 9.714 9.715',
  ],
  // simple-icons 的 Discord 图形（CC0）
  discord: [
    '0 0 24 24',
    'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z',
  ],
};
K.logo = (a, s = 14) =>
  `<svg class="mk" viewBox="${MARKS[a][0]}" width="${s}" height="${s}" fill="currentColor" aria-hidden="true"><path d="${MARKS[a][1]}"/></svg>`;

/** 行里的 T2：鼠标停上去看任务内容（K.tips）。 */
K.tid = (n) => `<span class="tid" data-task="${n}">T${n}</span>`;
/** 正文里的编号：T2 能停上去看，A1 能点开，别的只是编号。 */
const ref = (id) =>
  id[0] === 'T'
    ? `<button type="button" class="ref record-ref" data-task="${id.slice(1)}" aria-label="查看 ${id}">${id}</button>`
    : /^A1(-1)?$/.test(id)
      ? `<button type="button" class="ref" data-open aria-label="查看 ${id}">${id}</button>`
      : `<span class="ref">${id}</span>`;
/** 正文：`代码`、T2 这样的编号、@名字:状态。 */
K.rt = (s) =>
  K.esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/@([a-z][\w-]*)(?::(\w+))?/g, (_, n, st) => `<span class="wref">${K.si(st ?? 'working')}${n}</span>`)
    .replace(/(^|[^\w#-])([TDAQF]\d+(?:-\d+)?)(?![\w-])/g, (_, before, id) => before + ref(id));

/** 按 key 更新一列：没变的不动，变了的原地换内容，新的淡入。 */
K.sync = (box, items) => {
  const old = new Map([...box.children].map((c) => [c.dataset.k, c]));
  let prev = null;
  for (const { k, html, tag = 'div', cls = '' } of items) {
    let el = old.get(k);
    if (!el) {
      el = document.createElement(tag);
      el.dataset.k = k;
      el.className = `${cls} in`;
      el.innerHTML = html;
      el._h = html;
    } else {
      old.delete(k);
      if (el._h !== html) {
        el.innerHTML = html;
        el._h = html;
      }
    }
    const at = prev ? prev.nextSibling : box.firstChild;
    if (at !== el) box.insertBefore(el, at);
    prev = el;
  }
  old.forEach((el) => el.remove());
};

/* ───────── 故事 ───────── */
const STORY = {
  project: 'recipe-box',
  title: T('demo.title'),
  say: T('demo.say'),
  crew: {
    'search-plan': { role: 'plan', model: 'opus-5-5' },
    'search-index': { role: 'develop', model: 'gpt-6.1-sol' },
    'search-page': { role: 'design', model: 'opus-5-5' },
    'search-check': { role: 'review', model: 'gemini-4-neon' },
  },
  tasks: { 1: T('demo.task1'), 2: T('demo.task2'), 3: T('demo.task3'), 4: T('demo.task4') },
  bodies: { 1: T('demo.task1.body'), 2: T('demo.task2.body'), 3: T('demo.task3.body'), 4: T('demo.task4.body') },
  qs: [
    {
      n: 1,
      title: T('demo.q1'),
      impact: T('demo.q1.impact'),
      opts: [
        { v: 'big', label: T('demo.q1.big'), rec: true, desc: T('demo.q1.big.desc') },
        { v: 'rows', label: T('demo.q1.rows'), desc: T('demo.q1.rows.desc') },
      ],
    },
    {
      n: 2,
      title: T('demo.q2'),
      impact: T('demo.q2.impact'),
      opts: [
        { v: 'yes', label: T('demo.q2.yes'), rec: true, desc: T('demo.q2.yes.desc') },
        { v: 'no', label: T('demo.q2.no'), desc: T('demo.q2.no.desc') },
      ],
    },
  ],
  q3: {
    n: 3,
    title: T('demo.q3'),
    impact: T('demo.q3.impact'),
    opts: [
      { v: 'fill', label: T('demo.q3.fill'), rec: true },
      { v: 'skip', label: T('demo.q3.skip') },
    ],
  },
};
const ans = Object.fromEntries([...STORY.qs, STORY.q3].flatMap((q) => q.opts.map((o) => [o.v, o.label])));
K.ans = ans;

/** 线程里的几种行。 */
const row = {
  call: (t) =>
    `<div class="th-row tool">${K.ic('tool')}<span class="bd"><span class="ln"><span class="t">${t.replace(/T(\d)/g, '<span data-task="$1">T$1</span>')}</span></span></span></div>`,
  open: (w, i, t) =>
    `<div class="th-row mk">${K.ic('bot')}<span class="bd"><span class="ln"><span class="t">创建 <span class="wn">${w}</span><span class="role">${STORY.crew[w].role} · ${STORY.crew[w].model}</span></span></span><span class="sub">${K.tid(i)}${t}</span></span></div>`,
  send: (w, t) =>
    `<div class="th-row mk">${K.ic('send')}<span class="bd"><span class="ln"><span class="t">发给 <span class="wn">${w}</span></span></span><span class="sub">${t}</span></span></div>`,
  /** Worker 交回来的一句。commit 是它提交了的；文件 A1-1 能点开，旁边拉一根线出来说明。 */
  back: (w, i, t, { commit, file: [id, name] = [] } = {}) => {
    const git = commit ? `<span class="end"><span class="git">${K.ic('branch')}<span class="branch">main</span><span class="commit">· ${commit}</span></span></span>` : '';
    const inner = `${K.ic('doc')}<span class="id">${id}</span><span class="at">${name}</span>`;
    const chip =
      id === 'A1-1'
        ? `<button type="button" class="achip hot" data-open aria-label="查看 ${id} ${name}">${inner}</button><button type="button" class="spot" data-open tabindex="-1" aria-hidden="true"><i></i><span>${T('split.spot')}</span></button>`
        : `<span class="achip">${inner}</span>`;
    return `<div class="th-row turn-end">${K.ic('in')}<span class="bd"><span class="ln"><span class="who">${w}</span>${K.tid(i)}<span class="t ex">${t}</span></span></span>${git}</div>${id ? `<div class="th-files"><span class="achips">${chip}</span></div>` : ''}`;
  },
  /** 系统自己记的一行。 */
  sys: (t) => `<div class="th-sys">${K.ic('clock')}<span><span class="who">系统</span> ${t}</span></div>`,
  reply: (...ps) =>
    `<div class="reply">${ps.map((p) => (Array.isArray(p) ? `<ul>${p.map((li) => `<li>${K.rt(li)}</li>`).join('')}</ul>` : `<p>${K.rt(p)}</p>`)).join('')}</div>`,
  said: (html) => `<div class="ub-wrap"><div class="ub">${html}</div></div>`,
  /** 用 @ 直接发给 Worker 的一句。 */
  at: (w, t) => {
    const name = K.rt(`@${w}`);
    return `<div class="ub-wrap"><div class="ub">@${name} ${K.esc(t)}</div><span class="ub-to">直接发给了 ${name}</span></div>`;
  },
  answers: (pairs) =>
    row.said(pairs.map(([q, v]) => `<span class="a-line"><span class="q">Q${q}</span>${ans[v]}</span>`).join('')),
};
K.row = row;

/**
 * 故事走到第 n 步时工作页的样子（纯函数，a 是访客的回答，没答的按建议算）。
 * 0 还没说话 · 1 说了 · 2 开 search-plan · 3 方案交了 · 4 分两块同时做 · 5 两题答了，接着做 ·
 * 6 人在外面，search-index 又问一题 · 7 这一题也答了 · 8 夜里全做完了
 */
K.at = (n, a = {}) => {
  const { q1, q2, q3 } = { q1: 'big', q2: 'yes', q3: 'fill', ...a };
  const pick = { q1: ans[q1] };
  const s = { title: n >= 2 ? STORY.title : '新的 Coordinator', thinking: n === 1 || n === 3, workers: [], turns: [] };
  const W = (name, st, line, tm, task, done) => s.workers.push({ name, st, line, tm, task, done });

  // Workers 栏
  if (n === 2) W('search-plan', 'working', 'Read src/recipes/list.ts', '1m', 1);
  if (n === 3) W('search-plan', 'idle', T('demo.line.plan'), '0m', 1);
  if (n >= 4 && n < 8) {
    const index = {
      4: ['working', 'Write db/0007_search.sql', '1m'],
      5: ['working', q2 === 'yes' ? 'Write data/synonyms.json' : 'Bash pnpm test search', '2h'],
      6: ['waiting_user', T('demo.line.q3'), '4m'],
      7: ['working', q3 === 'fill' ? 'Write scripts/fill-ingredients.ts' : 'Bash pnpm test search', '刚刚'],
    }[n];
    const edit = q1 === 'big' ? 'Edit src/pages/Search.tsx' : 'Edit src/pages/SearchList.tsx';
    W('search-index', ...index, 2);
    W('search-page', 'working', n === 4 ? T('demo.line.page') : edit, n === 4 ? '1m' : '2m', 3);
    W('search-plan', 'idle', T('demo.line.plan'), n === 4 ? '1m' : '9h');
  }

  // 左栏，只在夜里那段用
  if (n === 8) {
    s.goal = T('demo.goal');
    s.sum = T('demo.sum');
    s.next = T('demo.next');
    s.tasks = [1, 2, 3, 4];
    s.decisions = [
      [T('demo.d1', pick), 1],
      [T(`demo.d2_${q2}`), 2],
      [T(`demo.d3_${q3}`), 3],
    ];
    s.artifacts = [
      [4, T('demo.report'), 'search-check', 'doc'],
      [3, `${STORY.tasks[3]} · ${ans.rows}`, 'search-page', 'page'],
      [2, `${STORY.tasks[3]} · ${ans.big}`, 'search-page', 'page'],
      [1, STORY.tasks[1], 'search-plan', 'doc'],
    ];
  }

  // Thread
  if (n >= 1)
    s.turns.push({
      k: 't1',
      batch: [row.said(K.esc(STORY.say))],
      acts: n >= 2 ? [row.call('write_status · create_task T1'), row.open('search-plan', 1, T('demo.open1'))] : [],
      tail: n >= 2 ? [row.reply(T('demo.reply1'))] : [],
    });
  if (n >= 3)
    s.turns.push({
      k: 't2',
      batch: [row.back('search-plan', 1, T('demo.back1'), { commit: '3f1c20a', file: ['A1-1', STORY.tasks[1]] })],
      acts:
        n >= 4
          ? [
              row.call('create_task T2 · create_task T3 · create_task T4'),
              row.open('search-index', 2, T('demo.open2')),
              row.open('search-page', 3, T('demo.open3')),
            ]
          : [],
      tail:
        n >= 4
          ? [row.reply(T('demo.reply2'), [T('demo.reply2a'), T('demo.reply2b')], T('demo.reply2c'))]
          : [],
    });
  if (n === 5)
    s.turns.push({
      k: 't4',
      batch: [row.answers([[1, q1], [2, q2]])],
      acts: [
        row.call('record_decision D1 · record_decision D2'),
        row.send('search-page', T('demo.send3', pick)),
        row.send('search-index', T(`demo.send2_${q2}`)),
      ],
      tail: [row.reply(T('demo.reply4'))],
    });
  return s;
};

/* ───────── 工作页 ───────── */
/** cols：要哪几栏，'lcr' 整页，'cr' 去掉左栏，'l'、'r' 单独一栏。 */
K.Work = class {
  constructor(root, { cols = 'lcr', widths = {}, dark = false, label = '' } = {}) {
    this.root = root;
    if (dark) root.dataset.theme = 'dark';
    if (label) root.setAttribute('aria-label', label);
    const w = { l: widths.l ?? '248px', c: 'minmax(0, 1fr)', r: widths.r ?? '316px' };
    const tpl = [...cols].map((c) => w[c]).join(' 1px ');
    const left = `<aside class="col left"><header class="head"><nav class="crumbs"><span class="ib link">${K.ic('home')}</span><span class="sep">›</span><span class="ib on">${K.ic('coord')}</span></nav></header><div class="scroll lbody"></div></aside>`;
    const center = `<div class="col center"><header class="head"><span class="title-btn"><span class="w-title"></span>${K.ic('down')}</span></header><div class="scroll th-scroll"><div class="th"></div></div><div class="dock"><div class="dock-in"><div class="composer"><textarea rows="1" readonly tabindex="-1" placeholder="说要做的事，或者问进展"></textarea></div><div class="under"><span class="rc-btn" style="margin-left:0">${K.ic('recap')}Recap</span><span class="add-file">${K.lu('plus', 14)}添加附件</span></div></div></div></div>`;
    const right = `<aside class="col right"><header class="head"><span class="rh-t">Workers</span></header><div class="scroll wklist"></div></aside>`;
    const parts = { l: left, c: center, r: right };
    root.innerHTML = `<div class="crd" style="grid-template-columns:${tpl}">${[...cols].map((c) => parts[c]).join('<div class="split"></div>')}</div>`;
  }
  render(s, { follow = true } = {}) {
    const q = (c) => K.$(c, this.root);
    if (q('.lbody')) this.left(q('.lbody'), s);
    if (q('.wklist')) this.workers(q('.wklist'), s);
    if (!q('.th')) return;
    q('.w-title').textContent = s.title;
    const th = q('.th');
    const turns = s.turns.map((t) => ({ k: t.k, t }));
    K.sync(th, [
      ...turns
        .map(({ k }) => ({ k, html: '', cls: 'th-turn', tag: 'article' }))
        .map((x) => ({ ...x, html: K.$(`[data-k="${x.k}"]`, th)?._h ?? '' })),
      ...(s.thinking ? [{ k: 'think', html: '<div class="th-row th-live"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>处理中</span></div>' }] : []),
    ]);
    for (const { k, t } of turns) {
      const el = K.$(`[data-k="${k}"]`, th);
      K.sync(el, [
        { k: 'b', html: t.batch.map((b) => `<div class="th-entry">${b}</div>`).join(''), cls: 'th-batch' },
        ...(t.acts.length ? [{ k: 'a', html: t.acts.map((x) => `<div>${x}</div>`).join(''), cls: 'th-acts' }] : []),
        ...t.tail.map((html, i) => ({ k: `r${i}`, html, cls: 'th-entry' })),
      ]);
    }
    if (!s.turns.length)
      K.sync(th, [
        { k: 'none', html: '<p class="th-empty">对 Coordinator 说要做的事</p>' },
      ]);
    if (follow) {
      const sc = q('.th-scroll');
      sc.scrollTo({ top: sc.scrollHeight, behavior: K.reduced ? 'auto' : 'smooth' });
    }
  }
  left(box, s) {
    const sec = (k, name, count, html) => ({
      k,
      tag: 'section',
      cls: 'sec',
      html: `<div class="sec-h">${name}${count ? `<span class="n">· ${count}</span>` : ''}${K.ic('down')}</div>${html}`,
    });
    const line = (ico, id, t, d) =>
      `<div class="row ${ico ? '' : 'noico solo'}"${id[0] === 'T' ? ` data-task="${id.slice(1)}"` : ''}>${ico ? `<span class="ico">${ico}</span>` : ''}<span class="main"><span class="t1"><span class="id">${id}</span>${t}</span>${d ? `<span class="t2">${d}</span>` : ''}</span></div>`;
    const rows = (all) => `<div class="rows">${all.join('')}</div>`;
    K.sync(box, [
      sec(
        's',
        'Status',
        0,
        `<div class="st"><p class="st-goal">${s.goal}</p><div class="st-sum st-md"><p>${K.rt(s.sum)}</p></div><div class="st-next"><p class="lbl">下一步</p><div class="st-md"><p>${K.rt(s.next)}</p></div></div></div>`,
      ),
      sec('t', 'Tasks', s.tasks.length, rows(s.tasks.map((i) => line(K.si('done'), `T${i}`, STORY.tasks[i])))),
      sec('d', 'Decisions', s.decisions.length, rows(s.decisions.map(([t, q]) => line('', `D${q}`, t, `你定的 · Q${q}`)))),
      sec('a', 'Artifacts', s.artifacts.length, rows(s.artifacts.map(([i, t, by, ic]) => line(K.ic(ic), `A${i}`, t, by)))),
    ]);
  }
  workers(box, s) {
    const groups = [
      ['waiting_user', '等你'],
      ['error', '出错'],
      ['working', '工作中'],
      ['idle', '空闲'],
      ['archived', '已归档'],
    ];
    const row = (w) => {
      const c = STORY.crew[w.name];
      return `<div class="row w"><span class="ico">${K.si(w.st)}</span><span class="main"><span class="t1"><span class="nm">${w.name}</span><span class="role">${c.role}</span><span class="model">· ${c.model}</span></span>${w.line ? `<span class="t2">${w.line}</span>` : ''}</span><span class="tm ${w.st === 'waiting_user' ? 'amber' : ''}">${w.tm}</span></div>${w.task ? `<div class="kids"><span class="kid" data-task="${w.task}">${K.si('doing')}<span class="id">T${w.task}</span><span class="t">${STORY.tasks[w.task]}</span></span></div>` : ''}`;
    };
    const list = groups
      .map(([st, name]) => [st, name, s.workers.filter((w) => w.st === st)])
      .filter(([, , ws]) => ws.length);
    if (!list.length)
      return K.sync(box, [{ k: 'none', html: '<p class="sec-empty">还没有 Worker。Coordinator 开了会出现在这里，按球在谁手里分组</p>' }]);
    K.sync(
      box,
      list.map(([st, name, ws]) => ({
        k: st,
        tag: 'section',
        cls: 'grp sec',
        html: `<div class="sec-h">${name}<span class="n">· ${ws.length}</span>${K.ic('down')}</div><div class="rows">${ws.map((w) => `<div>${row(w)}</div>`).join('')}</div>`,
      })),
    );
  }
};

/* ───────── 编号的悬停卡 ───────── */
/**
 * 停在 T2 上（触屏点一下）显示标题和任务内容，写法照 parts.tsx 的 PreviewRef、HoverTip.tsx。
 * 整页共用一张，挂在 body 上，不会被窗口裁掉；样子由产品的 .crd.tip 定。
 */
K.tips = () => {
  const at = document.createElement('div');
  at.className = 'tip-at';
  at.hidden = true;
  at.innerHTML = '<div class="crd tip" role="tooltip"></div>';
  document.body.append(at);
  let on = null,
    timer = 0;
  const hide = () => {
    clearTimeout(timer);
    at.hidden = true;
    on = null;
  };
  const show = (el) => {
    clearTimeout(timer);
    if (!el.isConnected) return;
    on = el;
    const n = el.dataset.task;
    at.firstChild.innerHTML = `<strong>T${n} · ${STORY.tasks[n]}</strong><span>${STORY.bodies[n]}</span>`;
    at.dataset.theme = el.closest('[data-theme]')?.dataset.theme ?? '';
    at.hidden = false;
    // 左边对齐，贴在下面；下面放不下就放上面
    const r = el.getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = at;
    const below = r.bottom + 6 + h < innerHeight;
    at.style.left = `${scrollX + Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8))}px`;
    at.style.top = `${scrollY + (below ? r.bottom + 6 : r.top - h - 6)}px`;
  };
  const of = (e) => e.target.closest?.('[data-task]');
  document.addEventListener('mouseover', (e) => {
    const el = of(e);
    if (el === on) return;
    hide();
    if (el) timer = setTimeout(show, 150, el);
  });
  document.addEventListener('focusin', (e) => of(e)?.matches(':focus-visible') && show(of(e)));
  document.addEventListener('focusout', hide);
  document.addEventListener('click', (e) => (of(e) ? show(of(e)) : hide()));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
  // 演示里面滚动时收起；整页滚动时它跟着页面走
  document.addEventListener('scroll', (e) => e.target !== document && hide(), { capture: true, passive: true });
};

/* ───────── 打开 Artifact ───────── */
/**
 * 点 A1-1 打开的查看器，结构、次序和用词照 CoordinatorFileViewer.tsx 和 FileViewer.tsx 的 SourceDialog：
 * 它用的是信号楼的纸面，不是工作页的黑白灰。产品里盖住整个窗口，这里盖住 root 这扇窗，整页照样能滚。
 */
K.viewer = (root) => {
  const name = 'search-plan.md';
  const task = (n, w) => `<tr><td>T${n}</td><td>${w}</td><td>${STORY.tasks[n]}</td></tr>`;
  const list = (...keys) => `<ul>${keys.map((k) => `<li>${T(k)}</li>`).join('')}</ul>`;
  const body = `<h1>${STORY.tasks[1]}</h1><p>${T('demo.goal')}</p>
    <h2>${T('demo.plan.how')}</h2>${list('demo.plan.how1', 'demo.plan.how2', 'demo.plan.how3')}
    <h2>${T('demo.plan.split')}</h2><table><thead><tr><th>Task</th><th>Worker</th><th>做什么</th></tr></thead><tbody>${task(2, 'search-index')}${task(3, 'search-page')}</tbody></table>
    <h2>${T('demo.plan.ask')}</h2>${list('demo.plan.ask1', 'demo.plan.ask2')}`;
  const text = [
    `# ${STORY.tasks[1]}`,
    T('demo.goal'),
    `## ${T('demo.plan.how')}`,
    [1, 2, 3].map((i) => `- ${T(`demo.plan.how${i}`)}`).join('\n'),
    `## ${T('demo.plan.split')}`,
    `| Task | Worker | 做什么 |\n|---|---|---|\n| T2 | search-index | ${STORY.tasks[2]} |\n| T3 | search-page | ${STORY.tasks[3]} |`,
    `## ${T('demo.plan.ask')}`,
    [1, 2].map((i) => `- ${T(`demo.plan.ask${i}`)}`).join('\n'),
  ].join('\n\n');
  let opener = null,
    url = '';
  const layer = () => K.$('.fv-layer', root);
  const close = () => {
    if (!layer()) return;
    layer().remove();
    URL.revokeObjectURL(url);
    opener?.focus({ preventScroll: true });
  };
  const open = (from) => {
    close();
    opener = from;
    url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const el = document.createElement('div');
    el.className = 'fv-layer';
    el.innerHTML = `<div class="fv" role="dialog" aria-label="${STORY.tasks[1]} A1-1" tabindex="-1"><header class="fv-head"><div class="fv-w"><p class="fv-t"><b>${STORY.tasks[1]}</b><span>A1-1</span></p><div class="fv-d"><p><u>search-plan</u> 交的 · ${K.md()} 09:41 · 显示的是交的时候存下的内容</p><p><code>~/code/${STORY.project}/docs/${name}</code> · <code>${(new Blob([text]).size / 1024).toFixed(1)} KB</code></p></div></div><a class="fv-b" href="${url}" target="_blank" rel="noopener">${K.lu('external-link', 14)}<span>新标签页打开</span></a><a class="fv-b" href="${url}" download="${name}">${K.lu('download', 14)}<span>下载</span></a><button type="button" class="fv-x" aria-label="关闭">${K.lu('x')}</button></header><div class="fv-md" tabindex="0" aria-label="${name} 的内容">${body}</div></div>`;
    el.addEventListener('click', (e) => (e.target === el || e.target.closest('.fv-x')) && close());
    el.addEventListener('keydown', (e) => e.key === 'Escape' && close());
    root.append(el);
    K.$('.fv', el).focus({ preventScroll: true });
  };
  root.addEventListener('click', (e) => {
    const from = e.target.closest('[data-open]');
    if (!from) return;
    root.classList.add('opened');
    // 说明文字打开以后就收掉，焦点回到文件名上
    open(from.matches('.spot') ? from.previousElementSibling : from);
  });
};

/* ───────── 答题面板 ───────── */
K.answer = (box, { qs, from, files = [], onPick, onSubmit, onClose, count = true }) => {
  const picks = {};
  let tab = 0;
  const last = qs.length;
  const el = document.createElement('section');
  el.className = 'apn in';
  const draw = () => {
    const review = tab === last;
    const q = qs[tab];
    const left = qs.filter((x) => !picks[x.n]).length;
    el.innerHTML = `
      <header class="qp-head"><div class="qp-origin"><div class="qp-from">来自 <span class="wref">${K.si('waiting_user')}${from}</span>${count ? `<span class="qp-count">· ${qs.length} 个问题</span>` : ''}</div></div>${onClose ? `<button type="button" class="qp-ic" data-x aria-label="收起">${K.lu('x')}</button>` : ''}</header>
      ${files.length ? `<div class="qp-shared"><div class="qp-filebox"><div class="qp-files"><div class="qp-main"><span class="achips">${files.map(([id, t, v]) => `<button type="button" class="achip" data-file="${v}">${K.ic('page')}<span class="id">${id}</span><span class="at">${t}</span></button>`).join('')}</span></div></div></div></div>` : ''}
      <div class="qp-low">
        ${qs.length > 1 ? `<nav class="qp-tabs">${qs.map((x, i) => `<button type="button" data-tab="${i}" ${tab === i ? 'aria-current="true"' : ''}><span class="qp-tab-n">Q${x.n}${picks[x.n] ? K.lu('check', 14) : ''}</span></button>`).join('')}<button type="button" data-tab="${last}" ${review ? 'aria-current="true"' : ''}><span class="qp-tab-n">核对</span></button></nav>` : ''}
        <div class="qp-pages"><section class="qp-page" data-shown="true">${
          review
            ? `<div class="qp-review">${qs.map((x, i) => `<button type="button" data-tab="${i}"><span class="id">Q${x.n}</span><span><small>${x.title}</small>${picks[x.n] ? ans[picks[x.n]] : '<em>没回答</em>'}</span><span class="qp-edit">改</span></button>`).join('')}</div>`
            : `<h3 class="qp-title">${q.title}</h3><p class="qp-impact">${q.impact}</p><div class="qp-opts" role="group" aria-label="${q.title}">${q.opts.map((o, i) => `<button type="button" class="opt qp-opt ${picks[q.n] === o.v ? 'chosen' : ''}" data-v="${o.v}" aria-pressed="${picks[q.n] === o.v}"><span class="key">${'ABCD'[i]}</span><span class="o-words"><span class="o-label">${o.label}</span>${o.rec ? '<span class="rec">建议</span>' : ''}${o.desc ? `<span class="o-desc">${o.desc}</span>` : ''}</span></button>`).join('')}</div>`
        }</section></div>
        <footer class="qp-foot"><div class="qp-bar">${
          review || qs.length === 1
            ? `<span class="qp-progress">${left ? `还有 ${left} 题没答` : qs.length > 1 ? `已答 ${qs.length} / ${qs.length}` : ''}</span><span class="grow"></span><button type="button" class="qp-btn solid" data-go ${left ? 'disabled' : ''}>提交</button>`
            : `<span class="qp-progress"><small>选了不会发出去，最后一起交</small></span><span class="grow"></span><button type="button" class="qp-btn solid" data-tab="${last}">核对答案</button>`
        }</div></footer>
      </div>`;
  };
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.file) return onPick?.(qs[0].n, t.dataset.file, true);
    if ('x' in t.dataset) return onClose();
    if (t.dataset.tab) {
      tab = +t.dataset.tab;
      return draw();
    }
    if (t.dataset.v) {
      picks[qs[tab].n] = t.dataset.v;
      onPick?.(qs[tab].n, t.dataset.v);
      draw();
      if (qs.length > 1) {
        await K.wait(380);
        tab += 1;
        draw();
      }
      return;
    }
    if ('go' in t.dataset) onSubmit({ ...picks });
  });
  draw();
  box.replaceChildren(el);
  return el;
};

/* ───────── Recap ───────── */
/**
 * 能从哪里看起：你跟 Coordinator 说过的话。答题、直接跟 Worker 说的话都不算，产品也这么算。
 * 弹框和卡片的结构、次序、用词照 RecapStart.tsx、RecapCard.tsx 和 coordinator-recap.ts。
 */
const STARTS = [
  {
    key: 'last',
    at: `${K.md()} 17:40`,
    span: '14 小时 50 分',
    said: T('demo.recap.leave'),
    lead: '你上一条消息，',
    note: '之后有 46 条记录',
    send: '/recap',
  },
  {
    key: 'first',
    at: `${K.md()} 09:12`,
    span: '23 小时 18 分',
    said: STORY.say,
    lead: '',
    note: '',
    send: `/recap 从「${[...STORY.say].slice(0, 40).join('')}」这条消息开始`,
  },
];
const RECAP_ASK = '要看从什么时候开始的事？';

K.recap = (a = {}, key = 'last') => {
  const { q1, q2, q3 } = { q1: 'big', q2: 'yes', q3: 'fill', ...a };
  const { at, span, said } = STARTS.find((x) => x.key === key);
  const all = key === 'first';
  const src = (id, text = id) =>
    ` <span class="from"><button type="button" class="${/^\d/.test(id) ? 'src' : 'ref'}" data-src="${id}"${/^\d/.test(id) ? '' : ` aria-label="查看 ${id}"`}>${text}</button></span>`;
  const sec = (name, items, cls = '') =>
    `<div class="rc-sec ${cls}" role="group" aria-label="${name}"><p class="name" aria-hidden="true">${name}</p><ul>${items.map(([t, id]) => `<li>${t}${src(id)}</li>`).join('')}</ul></div>`;
  return `<section class="recap in" aria-label="Recap"><div class="rc-bar">${K.ic('recap')}<b>Recap</b><span class="span">${at} 到 ${K.md(1)} 08:30<span class="len">，${span}</span></span></div>
    <p class="rc-head">${T('demo.recap.head')}</p>
    <div class="rc-asked"><p class="rc-said">你 ${at} 说：${K.esc(said)}</p><p class="a">${all ? T('demo.recap.out_all', { q1: ans[q1] }) : T('demo.recap.out')}${src('04:40', '看 04:40 的回复')}</p></div>
    ${sec('等你处理', [[T('demo.recap.need'), '04:40']], 'need')}
    ${sec('你该知道的', [[T('demo.recap.know'), '02:10']])}
    ${sec('完成了', [
      ...(all ? [[T('demo.back1'), 'T1']] : []),
      [T('demo.recap.done1', { q1: ans[q1] }), 'T3'],
      [T(`demo.recap.done2_${q3}`), 'T2'],
      [T('demo.recap.done3'), 'A4-1'],
    ])}
    ${sec('你定下的', [
      ...(all ? [[`${T('demo.d1', { q1: ans[q1] })}。`, 'D1'], [`${T(`demo.d2_${q2}`)}。`, 'D2']] : []),
      [`${T(`demo.d3_${q3}`)}。`, 'D3'],
    ])}
  </section>`;
};

/**
 * 08:30 那一段：输入框下面的 Recap、选从哪里看起的弹框、写好的卡片。
 * answers 给访客前面的回答；onSource(编号或时间, 按钮) 在点了出处时调用。
 */
K.recapPage = (root, { answers, onSource }) => {
  const name = 'recap-start';
  let sent = null, // 发出的是哪个起点
    writing = false,
    picked = 'last',
    run = 0;
  /** 产品在这个宽度换成手机版（CoordinatorFrame 的 usePhone）：输入栏是一行，弹框贴底。 */
  const phone = matchMedia('(max-width: 767.98px)');
  const at = (c) => K.$(c, root);
  const title = `<span class="title-btn"><span class="w-title">${STORY.title}</span>${K.ic('down')}</span>`;
  const thread = '<div class="scroll th-scroll"><div class="th ghost" aria-hidden="true"></div><div class="th now" aria-live="polite"></div></div>';
  const desk = () =>
    `<div class="crd"><div class="col center"><header class="head">${title}</header>${thread}<div class="dock"><div class="dock-in"><div class="rc-at"><div class="composer"><textarea rows="1" readonly tabindex="-1" placeholder="说要做的事，或者问进展"></textarea></div></div><div class="under"><button type="button" class="rc-btn" data-recap style="margin-left:0" aria-haspopup="dialog">${K.ic('recap')}Recap</button><span class="add-file">${K.lu('plus', 14)}添加附件</span></div></div></div></div></div>`;
  const hand = () =>
    `<div class="crd mobile"><div class="col center"><header class="head"><span class="mob-icon"><span class="back-ic">${K.lu('chevron-right', 22)}</span></span>${title}</header>${thread}<div class="dock"><div class="dock-in"><div class="composer"><span class="mob-icon mob-attach">${K.lu('plus', 20)}</span><button type="button" class="rc-ph" data-recap aria-haspopup="dialog">Recap</button><textarea rows="1" readonly tabindex="-1" placeholder="对 Coordinator 说…"></textarea><span class="mob-send off">${K.lu('arrow-up', 20)}</span></div></div></div></div></div>`;
  const start = (key) => STARTS.find((x) => x.key === key);
  const turn = (key, card) => `<article class="th-turn"><div class="th-batch">${row.said(K.esc(start(key).send))}</div>${card}</article>`;
  const wait = `<section class="recap" aria-label="Recap" aria-busy="true"><div class="rc-bar">${K.ic('recap')}<b>Recap</b></div><p class="rc-wait" role="status">正在整理这段时间的事<span>写好了就显示在这里</span></p></section>`;
  // 点之前是夜里留下的一长串记录，停在最后一条
  const night = (batch, acts, ...say) =>
    `<article class="th-turn"><div class="th-batch">${batch.map((b) => `<div class="th-entry">${b}</div>`).join('')}</div>${acts.length ? `<div class="th-acts">${acts.map((x) => `<div>${x}</div>`).join('')}</div>` : ''}${say.length ? row.reply(...say) : ''}</article>`;
  const before = ({ q1 = 'big', q2 = 'yes', q3 = 'fill' }) => [
    night([row.answers([[1, q1], [2, q2]])], [row.call('record_decision D1 · record_decision D2'), row.send('search-page', T('demo.send3', { q1: ans[q1] })), row.send('search-index', T(`demo.send2_${q2}`))], T('demo.reply4')),
    night([row.at('search-page', T('demo.talk.say')), row.back('search-page', 3, T('demo.talk.reply'), { commit: '19c4af8' })], []),
    night([row.said(T('demo.recap.leave'))], []),
    night([row.answers([[3, q3]])], [row.call('record_decision D3'), row.send('search-index', ans[q3])], T('demo.phone.reply')),
    night([row.back('search-page', 3, T('night.1'), { commit: 'c1e70a9' })], [row.call('set_task_status T3')]),
    night([row.sys('Coordinator 第 1 条会话已用 312,480 token，自动换到第 2 条会话')], []),
    night([row.sys('search-index 停滞：20 分钟没有输出')], [row.send('search-index', T('demo.nudge'))]),
    night([row.back('search-index', 2, T(`demo.recap.done2_${q3}`), { commit: '2ad9f73' })], [row.call('set_task_status T2'), row.open('search-check', 4, STORY.tasks[4])]),
    night([row.back('search-check', 4, T('night.4'))], [row.send('search-index', T('night.4'))]),
    night([row.back('search-index', 2, T('demo.fixed'), { commit: 'f5e1087' }), row.back('search-check', 4, T('night.5'), { file: ['A4-1', T('demo.report')] })], [row.call('set_task_status T4 · write_status')], T('demo.sum'), T('demo.next')),
  ].join('');
  const draw = () => {
    // 先占好卡片的高度，出来时下面的内容不动
    at('.ghost').innerHTML = turn('last', K.recap(answers(), 'last')).replaceAll('<button', '<button tabindex="-1"');
    at('.now').innerHTML = sent ? turn(sent, writing ? wait : K.recap(answers(), sent)) : before(answers());
    at('.now').classList.toggle('end', !sent || writing);
    at('.now').classList.toggle('dense', !sent);
  };
  const btn = () => at('[data-recap]');
  const pop = () => at('.rc-pop');
  const close = () => {
    (at('.rc-layer') ?? pop())?.remove();
    btn().dataset.state = 'closed';
  };
  const going = () => (at('.pop-f code').textContent = start(picked).send);
  const open = (focus, from = 'last') => {
    picked = from;
    const box = document.createElement('div');
    box.className = `crd rc-pop in${phone.matches ? ' sheet' : ''}`;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', RECAP_ASK);
    box.innerHTML = `<p class="pop-h">${RECAP_ASK}</p><form><div role="radiogroup" aria-label="${RECAP_ASK}">${STARTS.map((x) => `<label class="rc-opt${x.key === picked ? ' on' : ''}"><input type="radio" name="${name}" value="${x.key}"${x.key === picked ? ' checked' : ''}><span><span class="o-t">${x.lead}${x.span}前（${x.at}）</span><span class="o-q">${K.esc(x.said)}</span>${x.note ? `<span class="o-n">${x.note}</span>` : ''}</span></label>`).join('')}</div><textarea class="pop-in" rows="1" readonly tabindex="-1" placeholder="${phone.matches ? '都不是？写下从什么时候开始' : '都不是？写下从什么时候、从哪件事开始'}"></textarea><div class="pop-f"><span>会以你的名义发出 <code></code></span><button type="submit" class="send-b">发出</button></div></form>`;
    if (phone.matches) {
      // 贴在这台「手机」的底边，后面压暗；点压暗的地方也能关
      const layer = document.createElement('div');
      layer.className = 'rc-layer';
      layer.append(box);
      root.append(layer);
      box.tabIndex = -1;
    } else at('.rc-at').append(box);
    btn().dataset.state = 'open';
    going();
    if (focus) (phone.matches ? box : K.$('input:checked', box)).focus({ preventScroll: true });
  };
  const layout = () => {
    const was = pop() && picked;
    root.innerHTML = phone.matches ? hand() : desk();
    draw();
    if (was) open(false, was);
  };
  const send = async (key, byHand) => {
    const me = ++run;
    close();
    sent = key;
    writing = !K.reduced;
    draw();
    if (writing) {
      await K.wait(1500);
      if (me !== run) return;
      writing = false;
      draw();
    }
    // 手机上卡片比屏幕高：自己点的就带到开头，自己演的不动页面
    const { top } = at('.now .recap').getBoundingClientRect();
    if (byHand && top < 70) scrollBy({ top: top - 76 });
  };
  root.addEventListener('change', (e) => {
    if (e.target.name !== name) return;
    picked = e.target.value;
    K.$$('.rc-opt', root).forEach((el) => el.classList.toggle('on', K.$('input', el).checked));
    going();
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    send(picked, true);
    btn().focus({ preventScroll: true });
  });
  root.addEventListener('click', (e) => {
    const from = e.target.closest('[data-src]');
    if (from) return onSource(from.dataset.src, from);
    if (!e.target.closest('[data-recap]')) return;
    run++;
    if (writing) writing = false, draw();
    if (pop()) close();
    else open(true);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !pop()) return;
    close();
    btn().focus({ preventScroll: true });
  });
  // 动过手就不再自己往下演
  for (const type of ['pointerdown', 'keydown']) root.addEventListener(type, () => pop() && run++);
  document.addEventListener('pointerdown', (e) => {
    if (pop() && !pop().contains(e.target) && !btn().contains(e.target)) close();
  });
  phone.addEventListener('change', layout);
  layout();
  return {
    draw,
    /** 没人动手时自己演一遍：打开弹框，停一会儿，发出默认的那一条。again：从头再演。 */
    async play(again) {
      if (!again && (sent || pop() || run)) return;
      const me = ++run;
      if (again) {
        close();
        sent = null;
        writing = false;
        draw();
        await K.wait(1400);
        if (me !== run) return;
      }
      if (K.reduced) return send('last');
      open(false);
      await K.wait(3400);
      if (me === run && pop()) send(picked);
    },
  };
};

/* ───────── 网站 ───────── */
const DISHES = [
  ['番茄炒蛋', '12 分钟', '番茄 鸡蛋 葱', ['#d9472b', '#f6c445', '#e9a92f']],
  ['西红柿打卤面', '25 分钟', '西红柿 鸡蛋 面条', ['#d9583a', '#f0dcae', '#e8c98a']],
  ['番茄牛腩', '90 分钟', '番茄 牛腩 土豆', ['#b53a24', '#7c3b22', '#e3b55c']],
  ['凉拌西红柿', '5 分钟', '西红柿 白糖', ['#e2523a', '#ee7a5e', '#fbe9df']],
  ['番茄鸡蛋汤', '10 分钟', '番茄 鸡蛋 紫菜', ['#e8683f', '#f5cf63', '#3d4a3a']],
  ['西红柿土豆片', '18 分钟', '西红柿 土豆 蒜', ['#d4503a', '#efcf7e', '#e6bd62']],
  ['葱油拌面', '15 分钟', '面条 葱 酱油', ['#b98544', '#8a5a2b', '#5f8a3a']],
  ['麻婆豆腐', '20 分钟', '豆腐 肉末 花椒', ['#b8391f', '#f4e6cf', '#8f2c18']],
  ['青椒肉丝', '15 分钟', '青椒 猪肉', ['#4f8a3c', '#a5673c', '#74a94f']],
  ['蒜蓉西兰花', '10 分钟', '西兰花 蒜', ['#3f7d3a', '#64a052', '#f1e9cf']],
  ['土豆炖牛肉', '80 分钟', '土豆 牛肉 胡萝卜', ['#d99a3c', '#7a4023', '#e07b34']],
  ['蛋炒饭', '10 分钟', '米饭 鸡蛋 葱', ['#f3e3b8', '#f0bf45', '#6f9c45']],
];
const SAME = [
  ['番茄', '西红柿'],
  ['土豆', '马铃薯'],
];
K.dish = (cols, seed) => {
  let x = seed * 9301 + 49297;
  const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  let blobs = '';
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.283,
      d = Math.sqrt(r()) * 31,
      s = 3.4 + r() * 6;
    blobs += `<ellipse cx="${(80 + Math.cos(a) * d).toFixed(1)}" cy="${(60 + Math.sin(a) * d).toFixed(1)}" rx="${s.toFixed(1)}" ry="${(s * (0.55 + r() * 0.4)).toFixed(1)}" transform="rotate(${(r() * 180).toFixed(0)} ${(80 + Math.cos(a) * d).toFixed(1)} ${(60 + Math.sin(a) * d).toFixed(1)})" fill="${cols[Math.floor(r() * cols.length)]}"/>`;
  }
  return `<svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="160" height="120" fill="#ead9bd"/><circle cx="82" cy="63" r="50" fill="#000" opacity=".09"/><circle cx="80" cy="60" r="50" fill="#fffaf1"/><circle cx="80" cy="60" r="40" fill="#f6ecdb"/>${blobs}</svg>`;
};
K.find = (q, syn) => {
  const w = q.trim();
  if (!w) return { words: [], list: DISHES };
  const words = syn
    ? [w, ...SAME.filter((p) => p.includes(w)).flat()].filter((v, i, all) => all.indexOf(v) === i)
    : [w];
  return { words, list: DISHES.filter(([n, , m]) => words.some((x) => n.includes(x) || m.includes(x))) };
};
/** 11:38 旁边那两版设计稿。 */
K.site = (box, { design = 'big', syn = true, q = '番茄', max = 99 } = {}) => {
  const hl = (t, words) => words.reduce((s, w) => s.replaceAll(w, `<mark>${w}</mark>`), t);
  const list = () => {
    const { words, list } = K.find(q, syn);
    const rows = list.slice(0, max).map(([n, t, m, c]) => {
      const pic = `<div class="pic">${K.dish(c, DISHES.findIndex((d) => d[0] === n) + 3)}</div>`;
      return design === 'big'
        ? `<div class="dish">${pic}<div class="d-w"><div class="d-n">${hl(n, words)}</div><div class="d-m">${t}</div></div></div>`
        : `<div class="dish">${pic}<div style="min-width:0"><div class="d-n">${hl(n, words)}</div><div class="d-m">${hl(m, words)}</div></div><div class="d-t">${t}</div></div>`;
    });
    K.$('.ds-sum', box).textContent = words.length
      ? `${list.length} 道菜${words.length > 1 ? `，也找了「${words.slice(1).join('」「')}」` : ''}`
      : `全部 ${list.length} 道`;
    const el = K.$('.ds-list', box);
    el.className = `ds-list ${design}`;
    el.innerHTML = rows.join('') || '<p class="ds-none">没有这道菜。换个用料试试，比如「牛」「葱」「面」。</p>';
  };
  box.innerHTML = `<div class="dish-site"><div class="ds-bar"><span class="ds-name">灶边菜谱</span><label class="ds-q">${K.lu('search', 15)}<span>${K.esc(q)}</span></label></div><p class="ds-sum"></p><div class="ds-list"></div></div>`;
  list();
  const set = (next) => {
    ({ design = design, syn = syn } = next);
    list();
  };
  return { set };
};

/* ───────── 08:41 这一天的时间线 ─────────
   产品里没有这张图，所以画在页面的纸面上，不装进 .win。时刻和提交跟前面每一站、夜里的记录对得上，改一处要两处一起改。 */
const hm = (h, m = 0) => h * 60 + m; // 从第一天 00:00 起的分钟数，第二天接着往上加
const DAY = {
  from: hm(9, 12),
  to: hm(32, 41),
  away: [hm(17, 40), hm(32, 30)],
  you: [
    [hm(9, 12), T('final.you.1')],
    [hm(11, 46), T('final.you.2')],
    [hm(14, 20), T('final.you.3')],
    [hm(17, 40), T('final.you.4')],
    [hm(18, 52), T('final.you.5')],
    [hm(32, 30), T('final.you.6')],
  ],
  swap: hm(23, 5),
  // [从, 到, 状态]，不写状态是在工作，idle 待命，ask 等访客回答
  bars: {
    Coordinator: [
      [hm(9, 12), hm(23, 4), 'idle'],
      [hm(23, 12), hm(32, 41), 'idle'],
      [hm(9, 12), hm(9, 17)],
      [hm(9, 40), hm(9, 48)],
      [hm(11, 44), hm(11, 52)],
      [hm(14, 20), hm(14, 25)],
      [hm(17, 40), hm(17, 45)],
      [hm(18, 50), hm(18, 57)],
      [hm(21, 16), hm(21, 21)],
      [hm(22, 59), hm(23, 4)],
      [hm(23, 12), hm(23, 18)],
      [hm(25, 30), hm(25, 37)],
      [hm(26, 10), hm(26, 16)],
      [hm(28, 40), hm(28, 48)],
      [hm(32, 30), hm(32, 35)],
    ],
    'search-plan': [[hm(9, 13), hm(9, 41)]],
    'search-index': [
      [hm(9, 48), hm(18, 48)],
      [hm(18, 48), hm(18, 54), 'ask'],
      [hm(18, 54), hm(25, 48)],
      [hm(26, 10), hm(26, 52)],
    ],
    'search-page': [
      [hm(9, 48), hm(11, 38)],
      [hm(11, 38), hm(11, 48), 'ask'],
      [hm(11, 48), hm(21, 16)],
    ],
    'search-check': [
      [hm(25, 50), hm(26, 10)],
      [hm(26, 54), hm(28, 40)],
    ],
  },
  commits: ({ q1 = 'big', q2 = 'yes', q3 = 'fill' }) => ({
    'search-plan': [[hm(9, 39), '3f1c20a', STORY.tasks[1]]],
    'search-index': [
      [hm(10, 36), '8b02d1e', T('final.c.index1')],
      [hm(12, 18), 'c47a9f0', T('final.c.index2')],
      [hm(14, 2), '51e6b3d', T(`final.c.syn_${q2}`)],
      [hm(16, 25), 'e90d4c7', T('final.c.index4')],
      [hm(20, 40), '07fa6b2', T(`final.c.${q3}1`)],
      [hm(22, 31), 'b6c8e15', T(`final.c.${q3}2`)],
      [hm(25, 44), '2ad9f73', T('final.c.index7')],
      [hm(26, 49), 'f5e1087', T('final.c.index8')],
    ],
    'search-page': [
      [hm(11, 33), 'a0b7c54', T('final.c.page1')],
      [hm(13, 10), '6d3e92b', T('final.c.page2', { q1: K.ans[q1] })],
      [hm(14, 41), '19c4af8', T('final.c.page3')],
      [hm(16, 52), 'd27b60e', T('final.c.page4')],
      [hm(19, 20), '84f5d3c', T('final.c.page5')],
      [hm(21, 8), 'c1e70a9', T('final.c.page6')],
    ],
    'search-check': [[hm(28, 36), '7e4b8d1', T('demo.report')]],
  }),
};
const clock = (m) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

K.day = (box, answers) => {
  const names = Object.keys(DAY.bars);
  const nums = ['commits', 'away', 'workers', 'you'];
  const key = (k, text) => `<span><i class="${k}"></i>${text}</span>`;
  box.innerHTML = `<div class="day-n">${nums.map((n) => `<p><b data-n="${n}"></b> ${T(`final.n.${n}`)}</p>`).join('')}</div><div class="day-chart" tabindex="0" role="group" aria-label="这一天的时间线，按左右方向键逐条看"><svg aria-hidden="true"></svg></div><div class="day-key">${key('work', T('final.key.work'))}${key('idle', T('final.key.idle'))}${key('ask', T('final.key.ask'))}${key('dot', T('final.key.commit'))}</div><div class="day-foot"><p class="day-line" aria-live="polite">${T('final.hint')}</p><p class="note">${T('final.demo')}</p></div><ol class="day-list"></ol>`;
  const at = (s) => K.$(s, box);
  const chart = at('.day-chart'),
    svg = K.$('svg', chart);
  let events = [],
    now = DAY.to,
    picked = -1,
    X,
    rowAt;

  const say = (e) =>
    `<time>${clock(e.m)}</time><b>${e.who}</b><span>${K.esc(e.text)}</span>${e.hash ? `<code>${e.hash}</code>` : ''}`;
  /** 画到 t 为止：横条按时间裁掉，圆点到了才出现，上面的数字跟着数。 */
  const show = (t) => {
    now = t;
    K.$('.upto', svg).setAttribute('width', Math.max(0, X(t)));
    const sweep = K.$('.sweep', svg);
    sweep.setAttribute('transform', `translate(${X(t)} 0)`);
    sweep.style.display = t < DAY.to ? '' : 'none';
    K.$$('.ev', svg).forEach((g, i) => g.classList.toggle('on', events[i].m <= t));
    const past = events.filter((e) => e.m <= t),
      commits = past.filter((e) => e.hash);
    at('[data-n="commits"]').textContent = commits.length;
    at('[data-n="away"]').textContent = commits.filter((e) => e.m > DAY.away[0]).length;
    at('[data-n="workers"]').textContent = names.filter((n) => n !== 'Coordinator' && DAY.bars[n][0][0] <= t).length;
    at('[data-n="you"]').textContent = past.filter((e) => e.row === 0).length;
  };
  const pick = (i) => {
    picked = i;
    K.$$('.ev', svg).forEach((g, n) => g.classList.toggle('sel', n === i));
    if (i >= 0) at('.day-line').innerHTML = say(events[i]);
  };
  const draw = () => {
    const commits = DAY.commits(answers());
    events = [
      ...DAY.you.map(([m, text]) => ({ m, text, who: T('final.you'), row: 0 })),
      { m: DAY.swap, text: T('night.2'), who: 'Coordinator', row: 1, swap: true },
      ...names.flatMap((who, i) => (commits[who] ?? []).map(([m, hash, text]) => ({ m, hash, text, who, row: i + 1 }))),
    ].sort((a, b) => a.m - b.m);
    at('.day-list').innerHTML = events.map((e) => `<li>${say(e)}</li>`).join('');

    const W = chart.clientWidth,
      small = W < 560;
    const left = small ? 0 : 124,
      top = 32,
      step = small ? 47 : 43,
      high = small ? 12 : 14,
      drop = small ? 27 : 11;
    const H = top + step * (names.length + 1);
    X = (m) => left + ((m - DAY.from) / (DAY.to - DAY.from)) * (W - left - 7);
    rowAt = (y) => Math.floor((y - top) / step);
    const y = (row) => top + step * row + drop;
    const ticks = small
      ? [hm(9, 12), hm(14), hm(19), hm(24), hm(32, 41)]
      : [hm(9, 12), hm(12), hm(15), hm(18), hm(21), hm(24), hm(27), hm(30), hm(32, 41)];
    const axis = ticks.map(
      (m, i) =>
        `<text class="t" x="${X(m)}" y="13" text-anchor="${i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}">${clock(m)}</text><path class="grid" d="M${X(m)} ${top - 10}V${H}"/>`,
    );
    const label = (text, row) => `<text class="who" x="0" y="${small ? y(row) - 8 : y(row) + high - 2}">${text}</text>`;
    const bars = names.flatMap((who, i) =>
      DAY.bars[who].map(
        ([a, b, k = 'work']) =>
          `<rect class="${k}" x="${X(a)}" y="${y(i + 1)}" width="${Math.max(k === 'ask' ? 5 : 3, X(b) - X(a))}" height="${high}" rx="2.5"/>`,
      ),
    );
    const mid = y(0) + high / 2,
      gone = (X(hm(18, 52)) + X(hm(32, 30))) / 2;
    const dots = events.map((e) => {
      const cy = y(e.row) + high / 2;
      const mark = e.swap
        ? `<path class="cut" d="M${X(hm(23, 8))} ${cy - high / 2 - 4}v${high + 8}"/>`
        : `<circle class="${e.hash ? 'dot' : 'me'}" cx="${X(e.m)}" cy="${cy}" r="${(small ? 4.5 : 5.5) + (e.hash ? 0 : 0.5)}"/>`;
      return `<g class="ev"><circle class="ring" cx="${X(e.swap ? hm(23, 8) : e.m)}" cy="${cy}" r="${small ? 9 : 11}"/>${mark}</g>`;
    });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.innerHTML = `<defs><clipPath id="day-upto"><rect class="upto" x="0" y="0" height="${H}"/></clipPath></defs><rect class="gone" x="${X(DAY.away[0])}" y="${top - 10}" width="${X(DAY.away[1]) - X(DAY.away[0])}" height="${H - top + 10}"/>${axis.join('')}<path class="base" d="M${X(DAY.from)} ${mid}H${X(DAY.to)}"/><rect class="gone" x="${gone - 52}" y="${mid - 9}" width="104" height="18"/><text class="away" x="${gone}" y="${mid + 4.5}" text-anchor="middle">${T('final.away')}</text>${[T('final.you'), ...names].map(label).join('')}<g clip-path="url(#day-upto)">${bars.join('')}</g>${dots.join('')}<path class="sweep" d="M0 ${top - 10}V${H}"/>`;
    show(now);
    pick(picked);
  };

  // 离指针最近的那一颗，不用点得很准
  const nearest = (e) => {
    const r = svg.getBoundingClientRect(),
      x = e.clientX - r.left,
      row = rowAt(e.clientY - r.top);
    const far = (i) => Math.abs(X(events[i].m) - x);
    const i = events
      .map((_, i) => i)
      .filter((i) => events[i].row === row && events[i].m <= now && far(i) < 22)
      .sort((a, b) => far(a) - far(b))[0];
    if (i !== undefined && i !== picked) pick(i);
  };
  svg.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && nearest(e));
  svg.addEventListener('click', nearest);
  chart.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    pick(Math.min(events.length - 1, Math.max(0, picked < 0 ? (by > 0 ? 0 : events.length - 1) : picked + by)));
  });
  let width = 0;
  new ResizeObserver(() => {
    if (width === chart.clientWidth) return;
    width = chart.clientWidth;
    requestAnimationFrame(draw);
  }).observe(chart);

  const LAST = 3400;
  /** 从 09:12 扫到 08:41，只放一遍。 */
  const play = () => {
    if (K.reduced) return;
    const start = performance.now();
    const step = (t) => {
      const p = Math.min(1, Math.max(0, (t - start) / LAST));
      show(DAY.from + (DAY.to - DAY.from) * p);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  return { draw, play, hide: () => K.reduced || show(DAY.from - 1) };
};

/* ───────── Deck ───────── */
const DECK = {
  projects: ['recipe-box', 'shop-api', 'blog', 'ledger-app', 'dotfiles'],
  waits: [
    ['waiting_user', 'Q1–Q2', '搜索页用哪一版？', '网站加搜索', 'recipe-box', '6m'],
    ['waiting_user', 'Q4', '退款失败时，要不要自动重试？', '支付回调重做', 'shop-api', '24m'],
    ['flag', 'F1', '测试环境的证书明天到期', '支付回调重做', 'shop-api', '1h'],
  ],
  coords: [
    ['waiting_user', '网站加搜索', '#31', '1 个在工作', '等你 2', 'recipe-box', '刚刚'],
    ['working', '导入旧博客的文章', '#12', '3 个在工作', '', 'blog', '4m'],
    ['waiting_user', '支付回调重做', '#87 #90', '2 个在工作', '等你 2', 'shop-api', '24m'],
    ['working', '账单按月导出', '#9', '2 个在工作', '', 'ledger-app', '31m'],
    ['idle', '首页图片变慢', '#28', '都停下来了', '', 'recipe-box', '2h'],
  ],
  issues: [
    [
      '正在进行',
      [
        ['给网站加搜索', 'recipe-box'],
        ['支付回调偶尔重复入账', 'shop-api'],
        ['旧文章的图片链接', 'blog'],
      ],
    ],
    [
      '准备做',
      [
        ['收藏夹能分组', 'recipe-box'],
        ['账单支持多币种', 'ledger-app'],
      ],
    ],
    [
      '其余',
      [
        ['深色模式', 'recipe-box'],
        ['接口限流', 'shop-api'],
        ['换一个等宽字体', 'dotfiles'],
      ],
    ],
  ],
};
/** 按「开工」在这张 Deck 上加一个 Coordinator，「记成 Issue」加一条 Issue。 */
K.deck = (root, { cols = 'lc' } = {}) => {
  let text = '';
  const all = DECK.waits;
  const st = { pick: null, coords: [...DECK.coords], issues: DECK.issues.map(([g, rows]) => [g, [...rows]]), fresh: null };
  const target = () => st.pick ?? 'recipe-box';
  const draw = () => {
    const on = (p) => !st.pick || p === st.pick;
    const waits = all.filter((w) => on(w[4])),
      coords = st.coords.filter((c) => on(c[5]));
    const cell = (name, p) => {
      const w = all.filter((x) => !p || x[4] === p).length,
        c = st.coords.filter((x) => !p || x[5] === p).length,
        o = st.issues.flatMap(([, rows]) => rows).filter((x) => !p || x[1] === p).length;
      return `<button type="button" class="dk-cell" ${st.pick === p ? 'aria-current="page"' : ''} data-p="${p ?? ''}"><span class="dk-name">${name}</span><span class="dk-counts">${w ? `<span class="amber">${K.si('waiting_user')}${w}</span>` : ''}${c ? `<span>${K.lu('waypoints', 14)}${c}</span>` : ''}<span>${K.lu('circle-dot', 14)}${o}</span></span></button>`;
    };
    const issues = st.issues
      .map(([g, rows]) => [g, rows.filter((r) => on(r[1]))])
      .filter(([, rows]) => rows.length)
      .map(
        ([g, rows]) =>
          `<div class="dk-issue-group"><button type="button" class="dk-issue-fold" aria-expanded="true">${g}${K.lu('chevron-right', 13)}</button>${rows.map((r) => `<div class="dk-issue-row ${st.fresh === r ? 'touch' : ''}"><span class="dk-issue-hit"><span>${K.esc(r[0])}</span><small>${st.pick ? '' : r[1]}</small></span></div>`).join('')}</div>`,
      )
      .join('');
    const left = `<div class="dk-side dk-left"><aside class="dk-panel" style="width:100%"><header class="dk-head">${K.lu('house', 17)}</header><div class="dk-scroll"><div><nav><div class="dk-cells">${cell('全部', null)}${DECK.projects.map((p) => cell(p, p)).join('')}</div></nav><div class="dk-rule"></div><section class="dk-issues"><h2 class="dk-h">Issue</h2>${issues}</section></div></div></aside></div>`;
    const waitRow = ([s, id, t, c, p, tm]) =>
      `<div class="row"><span class="ico">${s === 'flag' ? `<span class="amber">${K.lu('flag', 15)}</span>` : K.si(s)}</span><span class="main"><span class="t1"><span class="id">${id}</span>${t}</span><span class="t2">${c}</span></span><span class="tm">${tm}${st.pick ? '' : `<span>${p}</span>`}</span></div>`;
    const coordRow = (r) => {
      const [s, t, no, w, y, p, tm] = r;
      return `<div class="row ${st.fresh === r ? 'touch' : ''}"><span class="ico">${K.si(s)}</span><span class="main"><span class="t1">${K.esc(t)}<span class="dk-numbers">${no}</span></span><span class="t2">${w}${y ? `<span class="sep-dot amber">${y}</span>` : ''}</span></span><span class="tm">${tm}${st.pick ? '' : `<span>${p}</span>`}</span></div>`;
    };
    const center = `<div class="dk-center"><div class="dk-content"><header class="dk-head"><h1>${st.pick ?? '全部'}</h1><span class="dk-location">${st.pick ? `mac-mini · ~/code/${st.pick}` : `${DECK.projects.length} 个 Project`}</span></header><div class="dk-dock"><section class="dk-start"><fieldset class="dk-start-box"><textarea rows="2" aria-label="要做的事" placeholder="写一句话，回车开一个 Coordinator">${K.esc(text)}</textarea>${K.startTools(target(), true)}</fieldset></section></div><div class="dk-scroll"><div class="dk-execution">
      <section class="dk-list dk-waits"><h2 class="dk-h">等你处理</h2>${waits.length ? `<div class="rows">${waits.map(waitRow).join('')}</div>` : '<p class="dk-empty">没有在等你的事</p>'}</section>
      <section class="dk-list"><h2 class="dk-h">进行中的 Coordinator</h2>${coords.length ? `<div class="rows">${coords.map(coordRow).join('')}</div>` : '<p class="dk-empty">没有进行中的 Coordinator</p>'}</section></div></div></div></div>`;
    const parts = { l: left, c: center };
    const tpl = [...cols].map((c) => (c === 'l' ? '284px' : 'minmax(0, 1fr)')).join(' 1px ');
    root.innerHTML = `<div class="crd dk" style="grid-template-columns:${tpl}">${[...cols].map((c) => parts[c]).join('<div class="dk-divider"></div>')}</div>`;
  };
  const start = () => {
    const t = K.$('textarea', root).value.trim();
    if (!t) return K.$('textarea', root).focus();
    text = '';
    st.fresh = ['working', t, '', '刚开工，在看代码', '', target(), '刚刚'];
    st.coords.unshift(st.fresh);
    draw();
  };
  const note = () => {
    const t = K.$('textarea', root).value.trim();
    if (!t) return K.$('textarea', root).focus();
    text = '';
    st.fresh = [t, target()];
    st.issues[2][1].unshift(st.fresh);
    draw();
  };
  root.addEventListener('click', (e) => {
    const c = e.target.closest('[data-p]');
    if (c) {
      text = K.$('textarea', root).value;
      st.pick = c.dataset.p || null;
      st.fresh = null;
      draw();
    } else if (e.target.closest('[data-go]')) start();
    else if (e.target.closest('[data-note]')) note();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !e.target.matches('textarea')) return;
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) note();
    else start();
  });
  draw();
};
/** 输入框下面那一排：Project、记成 Issue、开工。 */
K.startTools = (project, full = false) =>
  `<div class="dk-start-tools"><button type="button" class="dk-target" tabindex="-1">${K.lu('list', 15)}<span>${project}</span></button>${full ? `<button type="button" tabindex="-1">${K.lu('sliders-horizontal', 15)}选项</button>` : ''}<span class="dk-start-space"></span>${full ? '<button type="button" data-note>记成 Issue<kbd>⌘↵</kbd></button>' : ''}<button type="button" class="dk-start-go" data-go>开工<kbd>↵</kbd></button></div>`;

/* ───────── 手机 ───────── */
K.phone = (root, { onAnswer } = {}) => {
  const time = '18:52', date = K.md(0, true);
  const qs = [STORY.q3], from = 'search-index';
  root.classList.add('phone');
  const frame = (html, on) => {
    root.dataset.on = on;
    root.innerHTML = `<div class="scr" data-theme="dark">${html}<div class="status"><span>${time}</span><span>5G</span></div></div>`;
  };
  const head = `<header class="head" style="position:relative;z-index:1"><button type="button" class="mob-icon" data-back aria-label="返回">${K.lu('chevron-right', 22).replace('class="lucide', 'style="transform:scaleX(-1)" class="lucide')}</button><span class="title-btn"><span>${STORY.title}</span>${K.ic('down')}</span></header>`;
  const composer = `<div class="composer"><span class="mob-icon mob-attach">${K.lu('plus', 20)}</span><span class="rc-ph" style="line-height:36px">Recap</span><textarea rows="1" readonly tabindex="-1" placeholder="说要做的事…"></textarea><span class="mob-send" style="background:var(--fill);color:var(--text-3)">${K.lu('arrow-up', 20)}</span></div>`;
  const lock = (animate = true) => {
    frame(
      `<div class="lock"><div class="lk-d">${date}</div><div class="lk-t">${time}</div><div class="pushes"><button type="button" class="push ${animate ? 'in' : ''}" data-open><span class="p-h"><i>V</i>Vibench<span>现在</span></span><b>${STORY.title} · 有问题等你回答</b>${from} 问：${qs[0].title}</button></div></div>`,
      'lock',
    );
  };
  const thread = (extra = '') => `<div class="th" style="min-height:100%">${extra}</div>`;
  const ask = () => {
    frame(
      `<div class="crd mobile" data-surface="answer"><div class="col center">${head}<div class="scroll th-scroll">${thread(`<article class="th-turn"><div class="reply"><p>${K.rt(T('demo.phone.ask').replace(`@${from}`, `@${from}:waiting_user`))}</p></div></article>`)}</div></div><div class="mob-tray"></div></div>`,
      'ask',
    );
    K.answer(K.$('.mob-tray', root), {
      qs,
      from,
      count: qs.length > 1,
      onSubmit: (p) => {
        done(p);
        onAnswer?.(p);
      },
    });
  };
  const done = async (p) => {
    const lines = qs.map((x) => `<span class="a-line"><span class="q">Q${x.n}</span>${ans[p[x.n]]}</span>`).join('');
    const view = (tail) =>
      `<div class="crd mobile"><div class="col center">${head}<section class="mob-progress"><div class="mob-line"><div class="mob-next"><small>下一步</small><div class="st-md mob-clamp"><p>${tail ? '都交了就让 search-check 检查。' : '等你定这件事。'}</p></div></div></div><div class="mob-strip"><span class="mob-chip">${K.si('working')}<span class="chip-name">search-index</span><span class="chip-state">工作中</span></span><span class="mob-chip">${K.si('working')}<span class="chip-name">search-page</span><span class="chip-state">工作中</span></span></div></section><div class="scroll th-scroll">${thread(`<article class="th-turn"><div class="th-batch"><div class="ub-wrap"><div class="ub">${lines}</div></div></div>${tail}</article>`)}</div><div class="dock"><div class="dock-in">${composer}</div></div></div></div>`;
    frame(view(''), 'done');
    await K.wait(1100);
    if (root.dataset.on !== 'done') return;
    frame(
      view(
        `<div class="th-acts in"><div><div class="th-row mk">${K.ic('send')}<span class="bd"><span class="ln"><span class="t">发给 <span class="wn">${from}</span></span></span><span class="sub">${ans[p[qs[0].n]]}</span></span></div></div></div><div class="reply in"><p>${K.rt(T('demo.phone.reply'))}</p></div>`,
      ),
      'done',
    );
  };
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-open]')) ask();
    if (e.target.closest('[data-back]')) lock(false);
  });
  lock(false);
  return { lock, ask };
};

/* ───────── 页面的小事 ───────── */
K.inView = (el, fn, threshold = 0.45) => {
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          io.disconnect();
          fn();
        }
      }),
    { threshold },
  );
  io.observe(el);
};
K.start = () => {
  K.$$('[data-lu]').forEach((el) => (el.innerHTML = K.lu(el.dataset.lu, +el.dataset.s || 18)));
  K.$$('[data-logo]').forEach((el) => (el.innerHTML = K.logo(el.dataset.logo, +el.dataset.s || 15)));
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try {
      await navigator.clipboard.writeText(K.$('code', b.parentElement).textContent);
      b.textContent = T('copy.done');
    } catch {
      b.textContent = T('copy.fail');
    }
    // 没复制成也显示：访客接着会自己选中复制。不自动收起，从终端回来还看得到
    K.$('.copied', b.closest('li')).hidden = false;
    setTimeout(() => (b.textContent = T('copy.button')), 1600);
  });
};

/* ───────── 插手的两种办法 ───────── */
const toEnd = (sc) => sc.scrollTo({ top: sc.scrollHeight, behavior: K.reduced ? 'auto' : 'smooth' });

/**
 * 在 Coordinator 的输入框开头打 @，直接发给某个 Worker。候选、提示和气泡照 ThreadColumn.tsx 的 Composer
 * 和 lib/coordinator-mention.ts、coordinator-talk.ts。输入框是真的，访客能自己打；play() 自己演一遍。
 */
K.mention = (root, answers) => {
  const names = ['search-plan', 'search-index', 'search-page'];
  const work = new K.Work(root, { cols: 'c' });
  const ta = K.$('textarea', root),
    dock = K.$('.dock-in', root),
    composer = K.$('.composer', root);
  ta.readOnly = false;
  ta.removeAttribute('tabindex');
  ta.setAttribute('aria-label', '对 Coordinator 说，或用 @名字 对某个 Worker 说');
  const at = document.createElement('div');
  at.className = 'at-box';
  composer.replaceWith(at);
  at.append(composer);
  let turns = [],
    pick = 0,
    shut = '',
    script = 0, // 自己演到哪一遍，访客动了手就作废
    life = 0, // 重来过几次，上一次没等到的回答不再补
    n = 0;
  const draw = (thinking = false) => {
    work.render({ title: STORY.title, thinking, turns });
  };
  /** 开头的 @ 后面跟着谁；光标不在这一截里，或者已经选好了，就没有候选。 */
  const found = () => {
    const m = /^@([^\s]*)$/.exec(ta.value);
    return m && ta.value !== shut ? names.filter((x) => x.startsWith(m[1])) : [];
  };
  const list = () => {
    const all = found();
    pick = Math.min(pick, Math.max(0, all.length - 1));
    K.$('.at-list', at)?.remove();
    if (!all.length) return;
    const el = document.createElement('div');
    el.className = 'at-list';
    el.setAttribute('role', 'listbox');
    el.setAttribute('aria-label', '直接发给哪个 Worker');
    el.innerHTML = all
      .map((x, i) => `<div role="option" data-name="${x}" aria-selected="${i === pick}"><b>${x}</b><span>${STORY.crew[x].role}</span></div>`)
      .join('');
    at.append(el);
  };
  const type = (text) => {
    ta.value = text;
    list();
  };
  const fill = (name) => type(`@${name} `);
  const note = (name) => {
    K.$('.sent-to', dock)?.remove();
    if (name)
      at.insertAdjacentHTML('afterend', `<p class="sent-to" role="status">直接发给了 ${name}。Coordinator 下一批会看到这句话</p>`);
  };
  const send = async () => {
    const me = life;
    const [, name, text] = /^@(\S+)\s+([\s\S]+)$/.exec(ta.value.trim()) ?? [];
    const to = names.includes(name) ? name : null;
    const said = to ? text : ta.value.trim();
    if (!said) return;
    type('');
    const turn = { k: `m${++n}`, batch: [to ? row.at(to, said) : row.said(K.esc(said))], acts: [], tail: [] };
    turns.push(turn);
    note(to);
    draw(!to);
    await K.wait(1500);
    if (me !== life) return;
    const reply = T(said === T('demo.talk.say') ? 'demo.talk.reply' : 'demo.talk.reply_any');
    if (to) turn.batch.push(row.back(to, names.indexOf(to) + 1, reply, said === T('demo.talk.say') ? { commit: '19c4af8' } : {}));
    else turn.tail.push(row.reply(reply));
    draw();
  };
  ta.addEventListener('input', () => {
    note();
    pick = 0;
    shut = '';
    list();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const all = found();
    if (all.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) pick = (pick + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length;
    else if (all.length && ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab')) return e.preventDefault(), fill(all[pick]);
    else if (all.length && e.key === 'Escape') shut = ta.value;
    else if (e.key === 'Enter' && !e.shiftKey) return e.preventDefault(), send();
    else return;
    e.preventDefault();
    list();
  });
  at.addEventListener('mousedown', (e) => {
    const el = e.target.closest('[data-name]');
    if (!el) return;
    e.preventDefault();
    fill(el.dataset.name);
    ta.focus({ preventScroll: true });
  });
  const reset = () => {
    script++;
    life++;
    turns = [{ ...K.at(5, answers()).turns.at(-1) }];
    note();
    type('');
    draw();
  };
  reset();
  return {
    reset,
    stop: () => script++,
    /** 打 @、往下选到 search-page、写一句、发出去。 */
    async play() {
      reset();
      const me = script;
      const step = async (ms, fn) => {
        await K.wait(ms);
        if (me !== script) return false;
        fn();
        return true;
      };
      const down = () => (pick++, list());
      if (!(await step(700, () => ((pick = 0), type('@'))))) return false;
      if (!(await step(700, down)) || !(await step(320, down)) || !(await step(420, () => fill('search-page')))) return false;
      const head = ta.value;
      for (const c of K.reduced ? [T('demo.talk.say')] : T('demo.talk.say')) if (!(await step(55, () => (ta.value += c)))) return false;
      if (ta.value === head || !(await step(500, () => void 0))) return false;
      await send();
      return true;
    },
  };
};

/** 一个 Worker 的会话：刚才 @ 的那句已经在里面，接着往下聊，也能接管。 */
K.session = (root, answers) => {
  root.innerHTML = `<div class="crd" style="grid-template-columns:minmax(0,1fr)"><aside class="col right" style="grid-template-rows:52px minmax(0,1fr) auto auto"><header class="head"><nav class="bc"><span>Workers</span><span class="sep">›</span><span class="cur">search-page</span></nav></header><div class="scroll session-scroll"><div class="session"><div class="sitems"></div></div></div><div class="wd-talk"><span class="t-say"></span><button type="button" class="wd-sw" data-take></button></div><div class="dock wk-dock"><div class="dock-in"><div class="composer" style="display:flex;align-items:center;gap:8px"><textarea rows="1" aria-label="对 search-page 说" placeholder="对 search-page 说"></textarea><button type="button" data-send aria-label="发送" style="flex:none;width:28px;height:28px;border-radius:50%;background:var(--text-1);color:var(--bg);display:grid;place-items:center">${K.lu('arrow-up', 16)}</button></div></div></div></aside></div>`;
  const box = K.$('.sitems', root),
    ta = K.$('textarea', root);
  let took = false,
    items = [],
    n = 0,
    script = 0,
    life = 0;
  const said = (t) => `<div class="ub-wrap"><div class="ub">${K.esc(t)}</div><span class="c3">你直接说的</span></div>`;
  const reply = (t) => `<div class="reply"><p>${K.rt(t)}</p></div>`;
  const mode = () => {
    K.$('.t-say', root).textContent = took ? '你已接管，Coordinator 看不到这段对话' : 'Coordinator 看得到你在这里说的话';
    K.$('[data-take]', root).textContent = took ? '交回' : '接管';
  };
  const draw = () => {
    K.sync(box, items);
    toEnd(K.$('.session-scroll', root));
  };
  const add = (html) => {
    items.push({ k: `n${n++}`, html });
    draw();
  };
  const send = async () => {
    const t = ta.value.trim();
    if (!t) return;
    const me = life;
    ta.value = '';
    add(said(t));
    await K.wait(1200);
    if (me === life) add(reply(T(t === T('demo.talk.more') ? 'demo.talk.more_reply' : 'demo.talk.reply_any')));
  };
  K.$('[data-send]', root).onclick = send;
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    send();
  });
  K.$('[data-take]', root).onclick = () => {
    took = !took;
    mode();
    if (!took) add(reply(T('demo.talk.back')));
  };
  const reset = () => {
    script++;
    life++;
    took = false;
    items = [
      { k: 'a', html: `<div class="ub-wrap"><div class="ub">${T('demo.talk.task', { q1: ans[answers().q1 ?? 'big'] })}</div></div>` },
      { k: 'b', html: `<div class="worker-steps"><div class="step-group"><span class="step-summary">${K.ic('chev')}<span class="step-gist"><span><span class="step-tool" data-kind="read">Read</span> Home.tsx</span><span><span class="step-tool" data-kind="edit">Edit</span> Search.tsx</span></span><span>6 步</span></span></div></div>` },
      { k: 'c', html: reply(T('demo.talk.now')) },
      { k: 'd', html: said(`@search-page ${T('demo.talk.say')}`) },
      { k: 'e', html: reply(T('demo.talk.reply')) },
    ];
    ta.value = T('demo.talk.more');
    mode();
    draw();
  };
  reset();
  return {
    reset,
    stop: () => script++,
    /** 停一会儿让人看见上一句已经到了，再把预填的一句发出去。 */
    async play() {
      reset();
      const me = script;
      await K.wait(2200);
      if (me === script) await send();
    },
  };
};

/**
 * 14:20 的两扇窗叠在一起，轮流到前面来，每扇到前面就自己演一遍。
 * 访客动了手（点、按键、点上面的名字）就不再轮换，停在他要的那一扇。
 */
K.ways = (root, answers) => {
  const wins = { at: K.mention(K.$('#mention', root), answers), open: K.session(K.$('#session', root), answers) };
  let front = 'at',
    loop = 0,
    mine = false;
  const show = (way) => {
    front = way;
    K.$$('.way', root).forEach((el) => (el.dataset.front = el.dataset.way === way));
    K.$$('.way-tab', root).forEach((el) => el.setAttribute('aria-pressed', el.dataset.way === way));
  };
  const auto = async () => {
    const me = ++loop;
    root.dataset.auto = '';
    while (me === loop) {
      await wins[front].play();
      await K.wait(2800);
      if (me === loop) show(front === 'at' ? 'open' : 'at');
      await K.wait(600);
    }
  };
  const halt = () => {
    loop++;
    delete root.dataset.auto;
  };
  const take = () => {
    if (mine) return;
    mine = true;
    halt();
    wins[front].stop();
  };
  root.addEventListener('pointerdown', take, true);
  root.addEventListener('keydown', take, true);
  root.addEventListener('click', (e) => {
    const tab = e.target.closest('.way-tab'),
      back = e.target.closest('.way[data-front="false"]');
    if (!tab && !back) return;
    take();
    show((tab ?? back).dataset.way);
    if (tab) wins[front].play();
  });
  show('at');
  // 看得见才演，滚走就停
  new IntersectionObserver(([e]) => {
    if (mine || K.reduced) return;
    if (e.isIntersecting && !('auto' in root.dataset)) auto();
    else if (!e.isIntersecting) halt(), wins[front].stop();
  }, { threshold: 0.4 }).observe(root);
  return {
    /** 前面的题换了答案：两扇窗都照新答案重来。 */
    reset() {
      wins.at.reset();
      wins.open.reset();
      if ('auto' in root.dataset) auto();
    },
  };
};
