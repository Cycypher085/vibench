// Deck 画布三版共用的假数据和逻辑。build.py 把它拼进 DeckA、DeckB、DeckC，前面加一行 const VARIANT。
// 时刻和 Coordinator 画布的故事一样：今天 15:40。Coordinator 的名字、Q2、F2 沿用那边的故事。

const PJS = [
  { id: 'vibench', name: 'vibench', where: 'Atlas · ~/Code/vibench', mono: 'vb', closed: 86, weekDone: 6 },
  {
    id: 'vibench-site',
    name: 'vibench-site',
    where: 'Atlas · ~/Code/vibench-site',
    mono: 'vs',
    closed: 12,
    weekDone: 2,
    dot: 'amber',
  },
  {
    id: 'tinyhost',
    name: 'tinyhost',
    where: 'node · ~/src/tinyhost',
    mono: 'th',
    closed: 9,
    weekDone: 1,
    offline: true,
  },
  { id: 'dotfiles', name: 'dotfiles', where: 'Atlas · ~/dotfiles', mono: 'df', closed: 4, weekDone: 0 },
  { id: 'notes-sync', name: 'notes-sync', where: 'Atlas · ~/Code/notes-sync', mono: 'ns', closed: 3, weekDone: 0 },
  { id: 'orbit-ops', name: 'orbit-ops', where: 'Atlas · ~/ops/orbit', mono: 'mo', closed: 7, weekDone: 0, more: true },
  {
    id: 'recipe-box',
    name: 'recipe-box',
    where: 'Atlas · ~/Code/recipe-box',
    mono: 'rb',
    closed: 0,
    weekDone: 0,
    more: true,
  },
];

// coords：开工时记下的关系（只增不减）；by：建它的 Coordinator，没有就是用户记的
const ISSUES = [
  {
    id: 236,
    pj: 'vibench',
    title: 'Issue 全文搜索',
    planned: true,
    at: '11-28',
    coords: ['C7', 'C8'],
    atts: ['search-mock.png'],
    before: [241],
    desc: 'Issue 多了以后找不到旧的。要能按标题、描述、评论搜，三端（Web、CLI、托管 Web）一样。\n中文要能搜，结果里高亮关键词。',
  },
  { id: 241, pj: 'vibench', title: 'Issue 列表按标签筛选', planned: true, at: '12-06', after: [236], desc: '标签多选，和搜索一起用；筛选条件写进地址。' },
  {
    id: 238,
    pj: 'vibench',
    title: '托管 Web 断线后自动重连',
    planned: true,
    at: '12-03',
    coords: ['C5'],
    desc: '手机锁屏再打开，页面停在「连不上」，要手动刷新。',
  },
  {
    id: 240,
    pj: 'vibench',
    title: '设置页的深色模式有几处没跟着变',
    at: '今天 14:31',
    by: 'C5',
    desc: '在做离线提示时看到的：设置页「设备」一节的表格边框和按钮在深色下还是浅色。',
  },
  { id: 233, pj: 'vibench', title: 'Dispatcher 进程登记改成按会话', at: '12-02', coords: ['C6'], desc: '现在按进程组登记，子设备上重启之后对不上，结束会话时会漏掉进程。' },
  { id: 239, pj: 'vibench', title: 'Worker 的 session 里显示 context 占用', at: '12-05', desc: '和 Issue 会话一样，在头部写出用了多少。' },
  { id: 229, pj: 'vibench', title: 'CLI 的 zsh 补全', at: '11-30', coords: ['C3'], desc: '' },
  { id: 198, pj: 'vibench', title: 'Codex 的额度显示', at: '11-20', session: '验证没通过', desc: '' },
  { id: 224, pj: 'vibench', title: 'relay 的日志太吵', at: '11-26', desc: '每个心跳都打一行，一天几百 MB。' },
  { id: 8, pj: 'vibench-site', title: '第二版首屏', planned: true, at: '12-04', coords: ['C4'], desc: '首屏讲清楚「在手机上管 Mac 上的 Agent」，配一段演示。' },
  { id: 9, pj: 'vibench-site', title: '价格页的 FAQ', at: '12-01', desc: '' },
  { id: 12, pj: 'tinyhost', title: '版本下载页', planned: true, at: '12-07', session: 'plan 等你审阅', desc: '每个版本一页，列出文件、校验和、更新说明。' },
  { id: 11, pj: 'tinyhost', title: '上传大小的限制写进文档', at: '12-02', desc: '' },
  { id: 3, pj: 'dotfiles', title: 'mise 的配置迁移完', at: '11-18', desc: '还剩 python 和 go 两处没从 asdf 挪过来。' },
  { id: 5, pj: 'notes-sync', title: '冲突时两份都留着', at: '11-22', desc: '' },
  { id: 2, pj: 'orbit-ops', title: '备份脚本加上校验', at: '11-12', desc: '' },
  // 最近 24 小时里关掉的
  {
    id: 235,
    pj: 'vibench',
    title: 'Thread 的折叠记住上次的选择',
    at: '11-27',
    status: 'done',
    closedAt: '14:20',
    closedBy: 'C7',
    coords: ['C7'],
    desc: '',
  },
  {
    id: 230,
    pj: 'vibench',
    title: '去掉旧的 LIKE 搜索',
    at: '11-25',
    status: 'dropped',
    closedAt: '13:52',
    closedBy: 'C7',
    coords: ['C7'],
    desc: '',
  },
  {
    id: 7,
    pj: 'vibench-site',
    title: '导航栏在窄屏上换行',
    at: '12-01',
    status: 'done',
    closedAt: '昨天 18:05',
    closedBy: 'user',
    desc: '',
  },
];

const COORDS = [
  {
    id: 'C7',
    pj: 'vibench',
    title: 'Issue 全文搜索',
    icon: 'waiting_user',
    working: 5,
    wait: 1,
    at: '15:37',
    start: '今天 13:05',
  },
  {
    id: 'C6',
    pj: 'vibench',
    title: 'Dispatcher 进程登记重构',
    icon: 'waiting_user',
    working: 2,
    wait: 1,
    at: '15:21',
    start: '今天 10:12',
  },
  {
    id: 'C8',
    pj: 'vibench',
    title: '搜索的性能基线',
    icon: 'working',
    working: 1,
    wait: 0,
    at: '15:10',
    start: '今天 13:40',
  },
  {
    id: 'C5',
    pj: 'vibench',
    title: '托管 Web 的离线提示',
    icon: 'error',
    working: 0,
    halted: true,
    at: '14:48',
    start: '今天 11:30',
  },
  {
    id: 'C4',
    pj: 'vibench-site',
    title: '落地页第二版',
    icon: 'waiting_user',
    working: 1,
    wait: 1,
    at: '12:30',
    start: '今天 09:40',
  },
  { id: 'C3', pj: 'vibench', title: 'CLI 补全脚本', icon: 'idle', working: 0, at: '昨天', start: '昨天 16:02' },
  { id: 'C2', pj: 'vibench', title: '发布脚本拆分', icon: 'ended', ended: '11-25', at: '11-25' },
  { id: 'C1', pj: 'vibench', title: '中转的限流', icon: 'ended', ended: '11-24', at: '11-24' },
  { id: 'C0', pj: 'vibench-site', title: '落地页第一版', icon: 'ended', ended: '11-20', at: '11-20' },
];

// 等你处理：Coordinator 的一组
const WAITS = [
  {
    kind: 'q',
    coord: 'C7',
    pj: 'vibench',
    id: 'Q2–Q3',
    title: '问了 2 个问题：中文分词用哪种做法？',
    sub: 'search-api 问 · T3 写不了查询，T4、T7 排在后面',
    min: 39,
  },
  {
    kind: 'router',
    coord: 'C5',
    pj: 'vibench',
    title: 'Router 停下了',
    sub: '重送三次都没有回复，进去换一条 session 再试',
    min: 52,
  },
  {
    kind: 'flag',
    coord: 'C6',
    pj: 'vibench',
    id: 'F2',
    title: 'node 连不上，子设备的联调停着',
    sub: '挡着工作 · ssh 一直超时',
    min: 64,
  },
  {
    kind: 'q',
    coord: 'C4',
    pj: 'vibench-site',
    id: 'Q4',
    title: '首屏放一段录屏，还是一张静图？',
    sub: 'hero-media 问 · 两版稿都等这个',
    min: 190,
  },
];
// 等你处理：Issue 事件（Issue 执行会话里等你的事，点了去原来的 Issue 页）
const EVENTS = [
  { issue: 12, pj: 'tinyhost', kind: 'plan 等你审阅', min: 25 },
  { issue: 198, pj: 'vibench', kind: '验证没通过', min: 122 },
];

// 点开的 Issue 的动态里多出来的评论
const COMMENTS = {
  236: [
    { at: '12-06 09:30', who: '你', text: '先搜标题和描述，评论以后再说。' },
    {
      at: '今天 14:20',
      coord: 'C7',
      text: '方案定了：SQLite FTS5，Server、Web、CLI 共用一个搜索接口。索引表和迁移已经交了（T2）。\n停在：查询卡在中文分词的做法，在等你回答 Q2。还没做的：关键词高亮、给旧数据补索引。',
    },
  ],
  240: [],
};

const WORD = { waiting_user: '等你', error: '停下了', working: '在工作', idle: '空闲' };
const WCLS = { waiting_user: 'amber', error: 'red', working: '', idle: '' };

const ago = (m) => (m < 60 ? m + ' 分钟' : Math.floor(m / 60) + ' 小时' + (m % 60 ? ' ' + (m % 60) + ' 分' : ''));
const coordOf = (id) => COORDS.find((c) => c.id === id);
const pjOf = (id) => PJS.find((p) => p.id === id);

class Component extends DCLogic {
  st() {
    const s = this.state || {};
    const p = this.props || {};
    const v = (k, d) => (s[k] !== undefined ? s[k] : p[k] !== undefined && p[k] !== null && p[k] !== '' ? p[k] : d);
    const b = (k, d) => {
      const x = v(k, d);
      return x === true || x === 'true';
    };
    const tagsProp =
      typeof p.tags === 'string' && p.tags
        ? p.tags
            .split(',')
            .map((x) => Number(x.trim()))
            .filter(Boolean)
        : [];
    return {
      pj: v('project', ''),
      issue: Number(v('issue', 0)) || 0,
      tags: s.tags || tagsProp,
      opts: b('opts', false),
      pjPick: s.pjPick !== undefined ? s.pjPick : '',
      menu: s.menu !== undefined ? s.menu : b('avaOpen', false) ? 'ava' : null,
      moreOpen: !!s.moreOpen,
      recentOpen: s.recentOpen !== undefined ? s.recentOpen : b('recentOpen', false),
      closedOpen: !!s.closedOpen,
      endedOpen: !!s.endedOpen,
      fold: s.fold || {},
      inum: b('inum', false),
      theme: s.theme || (b('dark', false) ? 'dark' : 'auto'),
      noProjects: b('noProjects', false),
      rows: v('rows', 'one') === 'two' ? 'two' : 'one',
      botSlot: b('botSlot', true),
      dark: b('dark', false),
      hint: s.hint || null,
      toast: s.toast || '',
      planned: s.planned || {},
      status: s.status || {},
      added: s.added || [],
      myComments: s.myComments || {},
    };
  }
  set(x) {
    this.setState(x);
  }
  foldOf(s, k) {
    const shut = !!s.fold[k];
    return { open: !shut, cls: shut ? '' : 'open', toggle: () => this.set({ fold: Object.assign({}, s.fold, { [k]: !shut }) }) };
  }
  toast(text) {
    this.set({ toast: text });
    clearTimeout(this._tt);
    this._tt = setTimeout(() => this.set({ toast: '' }), 3600);
  }
  ta() {
    return document.getElementById('dk-ta-' + VARIANT);
  }

  // Issue 的当前样子：状态和「准备做」可以在画布里改
  issues(s) {
    const all = ISSUES.concat(s.added);
    return all.map((i) => {
      const status = s.status[i.id] ? s.status[i.id].to : i.status || 'open';
      const closedAt = s.status[i.id] ? '15:40' : i.closedAt;
      const closedBy = s.status[i.id] ? 'user' : i.closedBy;
      const planned = s.planned[i.id] !== undefined ? s.planned[i.id] : !!i.planned;
      return Object.assign({}, i, { status, closedAt, closedBy, planned });
    });
  }
  // 在做：Issue 是 open，带着它的 Coordinator 里有没 end 的（D370）
  doing(i) {
    if (i.status !== 'open') return [];
    return (i.coords || []).map(coordOf).filter((c) => c && !c.ended);
  }
  inPj(s, x) {
    return !s.pj || x.pj === s.pj;
  }

  start(s, text) {
    const pj = s.pj || s.pjPick;
    if (!pj) {
      this.set({ hint: { err: true, text: '先选一个 Project 再开工', need: true } });
      return;
    }
    const P = pjOf(pj);
    if (P && P.offline) {
      this.set({
        hint: {
          err: true,
          text: '开不了：' + P.name + ' 在 node 上，node 10 分钟前离线了。写的话和带着的 Issue 都还在。',
        },
      });
      return;
    }
    if (!text.trim() && !s.tags.length) return;
    const one = s.tags.length === 1 ? this.issues(s).find((i) => i.id === s.tags[0]) : null;
    const name = one ? one.title : text.trim().split('\n')[0].slice(0, 24);
    this.toast('画布里不跳转。真实的界面会建好 Coordinator「' + name + '」，把这句话交给 Router，进到它的工作页');
    const el = this.ta();
    if (el) el.value = '';
    this.set({ tags: [], hint: null });
  }
  record(s, text) {
    const t = text.trim();
    if (!t) {
      this.set({ hint: { err: true, text: '写点什么再记：第一行是标题，其余是描述' } });
      return;
    }
    const pj = s.pj || s.pjPick;
    if (!pj) {
      this.set({ hint: { err: true, text: '先选一个 Project，Issue 记在它下面', need: true } });
      return;
    }
    const lines = t.split('\n');
    const id = 242 + s.added.length;
    const it = { id, pj, title: lines[0], desc: lines.slice(1).join('\n'), at: '刚刚', fresh: true };
    const el = this.ta();
    if (el) el.value = '';
    this.set({ added: s.added.concat([it]), hint: null });
    this.toast('记成了 #' + id + '，在左栏最上面');
  }

  issueRow(s, i, opts) {
    const doing = this.doing(i);
    const P = pjOf(i.pj);
    const src = i.by ? coordOf(i.by).title + ' 建的' : '';
    const closedWho = i.closedBy === 'user' ? '你' : i.closedBy ? coordOf(i.closedBy).title : '';
    return {
      id: i.id,
      showNum: s.inum,
      title: i.title,
      at: i.status === 'open' ? i.at : i.closedAt,
      pj: s.pj ? '' : P.name,
      hasPj: !s.pj,
      planned: i.planned,
      doing: doing.length > 0,
      notDoing: doing.length === 0,
      doingN: doing.length,
      many: doing.length > 1,
      manyText: '在 ' + doing.length + ' 个 Coordinator 里做',
      crefs: doing.map((c) => ({
        icls: 'si si-' + c.icon,
        name: c.title,
        word: WORD[c.icon],
        wcls: WCLS[c.icon],
        go: () => this.toast('画布里不跳转：进到「' + c.title + '」的工作页'),
      })),
      src,
      hasSrc: !!src,
      session: i.session || '',
      fresh: !!i.fresh,
      closedText: (i.status === 'done' ? '做完了' : '不做了') + (closedWho ? ' · ' + closedWho + ' 关的' : ''),
      isDone: i.status === 'done',
      notPlanned: !i.planned,
      // A 的新画法（2026-12-10 用户）：一行只有标题，右边在「全部」时是 Project、选了 Project 时是时间；
      // 双行时第二行是描述的第一句，没有描述就只占一行
      right: s.pj ? (i.status === 'open' ? i.at : i.closedAt) : P.name,
      desc1: (i.desc || '').split('\n')[0],
      two: s.rows === 'two' && !!i.desc,
      twoCls: s.rows === 'two' && i.desc ? 'two' : '',
      closedWord: i.status === 'done' ? '做完了' : '不做了',
      // A 在行里写出每个 Coordinator；B 只在行尾画几个图标；C 一个时写名字，几个时写「在 N 个 Coordinator 里做」
      rowText: VARIANT === 'A',
      rowSum: VARIANT === 'C',
      one: doing.length === 1,
      c0: doing.length ? { icls: 'si si-' + doing[0].icon, name: doing[0].title, word: WORD[doing[0].icon], wcls: WCLS[doing[0].icon] } : {},
      iconsRight: VARIANT === 'B' && doing.length > 0,
      timeRight: !(VARIANT === 'B' && doing.length > 0),
      meta: [s.pj ? '' : P.name, src, i.fresh ? '刚记的' : ''].filter(Boolean).join(' · '),
      selCls: s.issue === i.id ? 'sel' : '',
      open: () => this.set({ issue: s.issue === i.id ? 0 : i.id, menu: null }),
      startIt: () => {
        if (s.tags.includes(i.id)) return;
        this.set({ tags: s.tags.concat([i.id]), hint: null, pjPick: s.pj ? s.pjPick : s.pjPick || i.pj });
      },
      inTags: s.tags.includes(i.id),
      planLabel: i.planned ? '去掉「准备做」' : '标上「准备做」',
      togglePlan: () => this.set({ planned: Object.assign({}, s.planned, { [i.id]: !i.planned }) }),
      reopen: () => this.set({ status: Object.assign({}, s.status, { [i.id]: { to: 'open' } }) }),
    };
  }

  detail(s, all) {
    const i = all.find((x) => x.id === s.issue);
    if (!i) return null;
    const row = this.issueRow(s, i);
    const P = pjOf(i.pj);
    const evs = [];
    evs.push({
      at: i.at,
      kind: 'made',
      text: i.by ? '' : '你记下了这个 Issue',
      by: i.by ? coordOf(i.by).title : '',
      byGo: i.by ? () => this.toast('画布里不跳转：进到「' + coordOf(i.by).title + '」的工作页') : null,
    });
    (i.coords || []).forEach((cid) => {
      const c = coordOf(cid);
      evs.push({
        at: c.start || c.ended,
        kind: 'start',
        coord: c.title,
        go: () => this.toast('画布里不跳转：进到「' + c.title + '」的工作页'),
      });
    });
    (COMMENTS[i.id] || []).forEach((m) =>
      evs.push({
        at: m.at,
        kind: 'comment',
        who: m.coord ? coordOf(m.coord).title : m.who,
        isCoord: !!m.coord,
        text: m.text,
      }),
    );
    if (i.status !== 'open')
      evs.push({ at: i.closedAt, kind: i.status, who: i.closedBy === 'user' ? '你' : coordOf(i.closedBy).title });
    (s.myComments[i.id] || []).forEach((m) => evs.push({ at: '15:40', kind: 'comment', who: '你', text: m }));
    const order = (e) =>
      e.at.startsWith('今天')
        ? '2' + e.at.slice(3)
        : e.at === '刚刚' || e.at === '15:40' || /^\d\d:\d\d$/.test(e.at)
          ? '2' + e.at
          : e.at.startsWith('昨天')
            ? '1' + e.at
            : '0' + e.at;
    evs.sort((a, b) => (order(a) < order(b) ? -1 : 1));
    const icon = { made: 'ic-dk-plus', start: 'ic-dk-play', comment: 'ic-dk-cm', done: 'ic-dk-done', dropped: 'ic-dk-drop' };
    const events = evs.map((e) => ({
      at: e.at,
      isMade: e.kind === 'made',
      madeByCoord: e.kind === 'made' && !!e.by,
      madeByUser: e.kind === 'made' && !e.by,
      by: e.by,
      byGo: e.byGo,
      isStart: e.kind === 'start',
      coord: e.coord,
      go: e.go,
      isComment: e.kind === 'comment',
      who: e.who,
      whoCls: e.isCoord ? 'who' : 'who',
      text: e.text,
      isClose: e.kind === 'done' || e.kind === 'dropped',
      closeWord: e.kind === 'done' ? '标成做完了' : '标成不做了',
      icon: icon[e.kind],
    }));
    const deps = [];
    (i.after || []).forEach((d) => deps.push({ text: '等 #' + d + ' 做完' }));
    (i.before || []).forEach((d) => deps.push({ text: '#' + d + ' 等它做完' }));
    return Object.assign({}, row, {
      pjName: P.name,
      desc: i.desc || '',
      noDesc: !i.desc,
      atts: (i.atts || []).map((n) => ({ name: n })),
      hasAtts: !!(i.atts && i.atts.length),
      src: i.by ? coordOf(i.by).title + ' 建的 · ' + i.at : '你记的 · ' + i.at,
      deps,
      hasDeps: deps.length > 0,
      events,
      isOpen: i.status === 'open',
      isClosed: i.status !== 'open',
      statusText: i.status === 'open' ? (row.doing ? '在做' : '没开工') : i.status === 'done' ? '做完了' : '不做了',
      closeOn: s.menu === 'close' ? 'on' : '',
      closeMenu: s.menu === 'close',
      toggleClose: () => this.set({ menu: s.menu === 'close' ? null : 'close' }),
      closeDone: () => this.set({ menu: null, status: Object.assign({}, s.status, { [i.id]: { to: 'done' } }) }),
      closeDrop: () => this.set({ menu: null, status: Object.assign({}, s.status, { [i.id]: { to: 'dropped' } }) }),
      reopenIt: () => this.set({ status: Object.assign({}, s.status, { [i.id]: { to: 'open' } }) }),
      goPage: () =>
        this.toast('画布里不跳转：去 ' + P.name + ' #' + i.id + ' 原来的 Issue 页，在那里能看会话、直接启动会话'),
      close: () => this.set({ issue: 0, menu: null }),
      commentKey: (e) => {
        const composing = e.nativeEvent && e.nativeEvent.isComposing;
        if (e.key !== 'Enter' || e.shiftKey || composing || e.keyCode === 229) return;
        e.preventDefault();
        const t = e.target.value.trim();
        if (!t) return;
        e.target.value = '';
        this.set({ myComments: Object.assign({}, s.myComments, { [i.id]: (s.myComments[i.id] || []).concat([t]) }) });
      },
    });
  }

  renderVals() {
    const s = this.st();
    const all = this.issues(s);
    const sel = s.pj ? pjOf(s.pj) : null;

    // ── Project ──
    const waitsOf = (pid) =>
      WAITS.filter((w) => !pid || w.pj === pid).length + EVENTS.filter((e) => !pid || e.pj === pid).length;
    const haltOf = (pid) => WAITS.some((w) => w.kind === 'router' && (!pid || w.pj === pid));
    const liveOf = (pid) => COORDS.filter((c) => !c.ended && (!pid || c.pj === pid)).length;
    const openOf = (pid) => all.filter((i) => i.status === 'open' && (!pid || i.pj === pid)).length;
    const cell = (P) => {
      const pid = P ? P.id : '';
      const w = waitsOf(pid);
      const live = liveOf(pid);
      const open = openOf(pid);
      const rest = [];
      if (live) rest.push(live + ' 个进行中');
      else rest.push(open + ' 个 Issue');
      return {
        id: pid,
        name: P ? P.name : '全部',
        mono: P ? P.mono : '',
        isAll: !P,
        notAll: !!P,
        w,
        hasW: w > 0,
        wText: '等你 ' + w,
        wcls: haltOf(pid) && P ? 'red' : 'amber',
        wIcls: haltOf(pid) && P ? 'si si-error' : 'si si-waiting_user',
        live,
        hasLive: live > 0,
        open,
        rest: rest.join(''),
        restSep: w > 0,
        dot: P && P.dot ? P.dot : '',
        hasDot: !!(P && P.dot),
        selCls: s.pj === pid ? 'sel' : '',
        pick: () =>
          this.set({
            project: pid,
            issue: 0,
            menu: null,
            hint: null,
            pjPick: '',
            tags: s.tags.filter((t) => !pid || (all.find((i) => i.id === t) || {}).pj === pid),
          }),
      };
    };
    const shown = PJS.filter((P) => !P.more);
    const more = PJS.filter((P) => P.more);
    const selInMore = sel && sel.more;
    const pjCells = [cell(null)].concat((s.moreOpen || selInMore ? PJS : shown).map(cell));

    // ── Issue ──
    const mine = all.filter((i) => this.inPj(s, i));
    const open = mine.filter((i) => i.status === 'open');
    const fresh = open.filter((i) => i.fresh).reverse();
    const planned = open.filter((i) => i.planned && !i.fresh);
    const rest = open.filter((i) => !i.planned && !i.fresh);
    const recent = mine.filter((i) => i.status !== 'open');
    const closedN = (s.pj ? sel.closed : PJS.reduce((n, P) => n + P.closed, 0)) + recent.length;
    const row = (i) => this.issueRow(s, i);
    const doingN = open.filter((i) => this.doing(i).length).length;
    // 三类（2026-12-10 用户）：正在进行（开工进了 Coordinator 的）、准备做、其余
    const going = open.filter((i) => this.doing(i).length);
    const ready = open.filter((i) => i.planned && !this.doing(i).length);
    const others = fresh.concat(open.filter((i) => !i.planned && !i.fresh && !this.doing(i).length));

    // ── 等你处理 ──
    const waits = WAITS.filter((w) => this.inPj(s, w))
      .slice()
      .sort((a, b) => (VARIANT === 'B' ? a.min - b.min : b.min - a.min))
      .map((w) => {
        const c = coordOf(w.coord);
        return {
          isQ: w.kind === 'q',
          isFlag: w.kind === 'flag',
          isRouter: w.kind === 'router',
          icls: w.kind === 'q' ? 'si si-waiting_user' : w.kind === 'router' ? 'si si-error' : '',
          id: w.id || '',
          hasId: !!w.id,
          title: w.title,
          coord: c.title,
          pj: s.pj ? '' : pjOf(w.pj).name,
          hasPj: !s.pj,
          sub: w.sub,
          wait: ago(w.min),
          go: () =>
            this.toast(
              '画布里不跳转：进到「' +
                c.title +
                '」的工作页，' +
                (w.kind === 'q'
                  ? '这一组的答题面板开着'
                  : w.kind === 'flag'
                    ? '左栏定位到 ' + w.id
                    : 'Thread 停在停下的那一块'),
            ),
        };
      });
    const events = EVENTS.filter((e) => this.inPj(s, e))
      .slice()
      .sort((a, b) => (VARIANT === 'B' ? a.min - b.min : b.min - a.min))
      .map((e) => {
        const i = all.find((x) => x.id === e.issue);
        return {
          title: i.title,
          id: '#' + i.id,
          kind: e.kind,
          pj: s.pj ? '' : pjOf(e.pj).name,
          hasPj: !s.pj,
          wait: ago(e.min),
          go: () => this.toast('画布里不跳转：去 ' + pjOf(e.pj).name + ' #' + i.id + ' 原来的 Issue 页'),
        };
      });
    const waitN = waits.length + events.length;

    // ── Coordinator ──
    const live = COORDS.filter((c) => !c.ended && this.inPj(s, c)).map((c) => {
      const iss = all.filter((i) => (i.coords || []).includes(c.id));
      return {
        icls: 'si si-' + c.icon,
        title: c.title,
        pj: s.pj ? '' : pjOf(c.pj).name,
        hasPj: !s.pj,
        workText: c.working ? c.working + ' 个在工作' : '没有在工作的',
        wait: c.halted ? 'Router 停下了' : c.wait ? '等你 ' + c.wait : '',
        waitCls: c.halted ? 'red' : 'amber',
        tags: iss.map((i) => '#' + i.id).join(' '),
        hasTags: iss.length > 0,
        at: c.at,
        go: () => this.toast('画布里不跳转：进到「' + c.title + '」的工作页'),
      };
    });
    const ended = COORDS.filter((c) => c.ended && this.inPj(s, c)).map((c) => ({
      icls: 'si si-ended',
      title: c.title,
      sub: (s.pj ? '' : pjOf(c.pj).name + ' · ') + c.ended + ' end',
      at: c.at,
      reopen: () => this.toast('重新打开「' + c.title + '」：它回到进行中，带过的 Issue 的动态里记一条'),
    }));

    // ── 统计（只有工作量，D378）──
    const nums = [
      { n: open.length, l: 'open 的 Issue' },
      { n: open.filter((i) => i.planned).length, l: '其中准备做' },
      { n: live.length, l: '进行中的 Coordinator' },
      { n: s.pj ? sel.weekDone : PJS.reduce((n, P) => n + P.weekDone, 0), l: '这周做完的 Issue' },
    ];
    const ptab = PJS.map((P) => {
      const w = waitsOf(P.id);
      const o = openOf(P.id);
      const l = liveOf(P.id);
      return {
        name: P.name,
        w: w || '–',
        wcls: w ? 'amber' : 'zero',
        open: o,
        planned: all.filter((i) => i.pj === P.id && i.status === 'open' && i.planned).length || '–',
        live: l || '–',
        lcls: l ? '' : 'zero',
        done: P.weekDone || '–',
        dcls: P.weekDone ? '' : 'zero',
        pick: () => this.set({ project: P.id, issue: 0, menu: null, hint: null }),
      };
    });

    // ── 输入框 ──
    const tagIssues = s.tags.map((id) => all.find((i) => i.id === id)).filter(Boolean);
    const tags = tagIssues.map((i) => ({
      id: i.id,
      title: i.title,
      remove: () => this.set({ tags: s.tags.filter((t) => t !== i.id), hint: null }),
    }));
    const busy = tagIssues.filter((i) => this.doing(i).length);
    const busyText = busy
      .map(
        (i) =>
          '#' +
          i.id +
          ' 正在「' +
          this.doing(i)
            .map((c) => c.title)
            .join('」「') +
          '」里做',
      )
      .join('；');
    const pjPick = s.pjPick ? pjOf(s.pjPick) : null;
    const startKey = (e) => {
      const composing = e.nativeEvent && e.nativeEvent.isComposing;
      if (e.key !== 'Enter' || e.shiftKey || composing || e.keyCode === 229) return;
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) this.record(s, e.target.value);
      else this.start(s, e.target.value);
    };

    const d = this.detail(s, all);
    const L = VARIANT === 'C' ? 300 : VARIANT === 'B' ? 320 : 300;
    let cols;
    if (VARIANT === 'A') cols = '300px 1px minmax(0, 1fr) 1px 300px';
    if (VARIANT === 'B') cols = '76px 1px 320px 1px minmax(0, 1fr) 1px 280px';
    if (VARIANT === 'C')
      cols = d ? '300px 1px 500px 1px minmax(0, 1fr) 0px 0px' : '300px 1px 0px 0px minmax(0, 1fr) 1px 260px';

    const noPj = s.noProjects;
    const emptyPj = !!sel && !mine.length && !live.length && !ended.length;
    const hint = s.hint ? s.hint : busy.length ? { text: busyText + '。照样能再开一个。' } : null;

    return {
      darkCls: s.dark ? 'dark' : '',
      inumCls: s.inum ? 'inum' : '',
      cols,
      L,
      // Project
      pjCells,
      pjShown: [cell(null)].concat(shown.map(cell)),
      pjMore: more.map(cell),
      moreLabel: s.moreOpen || selInMore ? '收起' : '另外 ' + more.length + ' 个',
      toggleMore: () => this.set({ moreOpen: !s.moreOpen }),
      moreOpen: s.moreOpen || selInMore,
      hasSel: !!sel,
      noSel: !sel,
      selName: sel ? sel.name : '全部',
      selWhere: sel ? sel.where : PJS.length + ' 个 Project',
      goSettings: () => this.toast('画布里不跳转：去 ' + (sel ? sel.name : '') + ' 的设置页'),
      addPj: () => this.toast('画布里不跳转：添加 Project（原来项目列表上的那个入口）'),
      goBoard: () => this.toast('画布里不跳转：去 ' + (sel ? sel.name : '') + ' 的看板'),
      goList: () =>
        sel ? this.toast('画布里不跳转：去 ' + sel.name + ' 原来的 Issue 列表页，那里能搜索、筛选') : null,
      noProjects: noPj,
      hasProjects: !noPj,
      emptyPj,
      notEmptyPj: !emptyPj && !noPj,
      // Issue
      going: going.map(row),
      hasGoing: going.length > 0,
      ready: ready.map(row),
      hasReady: ready.length > 0,
      others: others.map(row),
      hasOthers: others.length > 0,
      goingN: going.length,
      readyN: ready.length,
      othersN: others.length,
      fresh: fresh.map(row),
      hasFresh: fresh.length > 0,
      planned: planned.map(row),
      hasPlanned: planned.length > 0,
      rest: rest.map(row),
      hasRest: rest.length > 0,
      openN: open.length,
      doingN,
      noIssues: !open.length,
      recent: recent.map(row),
      hasRecent: recent.length > 0,
      recentLabel: '最近关掉的 · ' + recent.length,
      recentOpen: s.recentOpen,
      recentCls: s.recentOpen ? 'open' : '',
      toggleRecent: () => this.set({ recentOpen: !s.recentOpen }),
      closedLabel: '全部已关掉的 · ' + closedN,
      closedCls: s.closedOpen ? 'open' : '',
      toggleClosed: () => this.toast('画布里只画了最近 24 小时的。这一行展开是全部 done 和 dropped 的，按关掉的时间排'),
      // 等你处理
      waits,
      events,
      hasWaits: waits.length > 0,
      hasEvents: events.length > 0,
      groups: events.length > 0,
      noGroups: events.length === 0,
      waitN,
      noWait: waitN === 0,
      orderText: VARIANT === 'B' ? '最新的在上' : '等得最久的在上',
      waitsN: waits.length,
      eventsN: events.length,
      // 分组可以折叠（2026-12-10 用户，照 Orca：组名左边一个小箭头）
      fGoing: this.foldOf(s, 'going'),
      fReady: this.foldOf(s, 'ready'),
      fOthers: this.foldOf(s, 'others'),
      fWq: this.foldOf(s, 'wq'),
      fWe: this.foldOf(s, 'we'),
      // Coordinator
      live,
      hasLive: live.length > 0,
      noLive: live.length === 0,
      liveN: live.length,
      ended,
      hasEnded: ended.length > 0,
      endedLabel: '最近结束的 · ' + ended.length,
      endedOpen: s.endedOpen,
      endedCls: s.endedOpen ? 'open' : '',
      toggleEnded: () => this.set({ endedOpen: !s.endedOpen }),
      // 统计
      nums,
      ptab,
      botSlot: s.botSlot,
      // 输入框
      taId: 'dk-ta-' + VARIANT,
      tags,
      hasTags: tags.length > 0,
      ph: tags.length
        ? '补一句话，或者直接回车开工'
        : sel
          ? '写一句话，回车开一个 Coordinator'
          : '写一句话，回车开一个 Coordinator（先选 Project）',
      startKey,
      startNow: () => {
        const el = this.ta();
        this.start(s, el ? el.value : '');
      },
      recordNow: () => {
        const el = this.ta();
        this.record(s, el ? el.value : '');
      },
      needPj: !sel,
      pjPickLabel: pjPick ? pjPick.name : '选 Project',
      pjPickCls: (s.menu === 'pick' ? 'on ' : '') + (!pjPick && s.hint && s.hint.need ? 'need' : ''),
      togglePick: () => this.set({ menu: s.menu === 'pick' ? null : 'pick' }),
      pickMenu: s.menu === 'pick',
      pickList: PJS.map((P) => ({
        name: P.name,
        where: P.where,
        cls: s.pjPick === P.id ? 'on' : '',
        pick: () => this.set({ pjPick: P.id, menu: null, hint: null }),
      })),
      optsOn: s.opts ? 'on' : '',
      opts: s.opts,
      toggleOpts: () => this.set({ opts: !s.opts }),
      attach: () => this.toast('附件：拖进来或粘贴，和工作页的输入框一样'),
      hint: hint ? hint.text : '',
      hasHint: !!hint,
      hintCls: hint && hint.err ? 'err' : '',
      // Issue 打开
      d: d || {},
      hasD: !!d,
      noD: !d,
      dSplit: '',
      moreShort: s.moreOpen || selInMore ? '−' : '+' + more.length,
      heroTop: '44px',
      heroTitle: true,
      hasAny: waitN > 0,
      avaRight: (VARIANT === 'A' ? 311 : VARIANT === 'B' ? 293 : d ? 12 : 273) + 'px',
      toastRight: (VARIANT === 'A' ? 325 : VARIANT === 'B' ? 305 : d ? 24 : 285) + 'px',
      hasClosed: closedN > 0,
      // 头像菜单
      avaOn: s.menu === 'ava' ? 'on' : '',
      avaMenu: s.menu === 'ava',
      toggleAva: () => this.set({ menu: s.menu === 'ava' ? null : 'ava' }),
      menuBack: !!s.menu && s.menu !== 'close',
      closeMenus: () => this.set({ menu: null }),
      // 头像菜单（2026-12-10 用户）：沿用现在的菜单，去掉 Deck 已经取代的「项目」，加 Workbench；额度不单独放，看设备
      mGo: {
        account: () => this.toast('画布里不跳转：去账号页'),
        devices: () => this.toast('画布里不跳转：去设备页，每台设备的额度在那里'),
        agents: () => this.toast('画布里不跳转：去 Agents 页'),
        prompts: () => this.toast('画布里不跳转：去提示词页'),
        herdr: () => this.toast('画布里不跳转：去 herdr 页，2 个 Agent 在等你'),
        colors: () => this.toast('画布里不跳转：去外观页（颜色和分类）'),
        workbench: () => this.toast('画布里不跳转：去 Workbench'),
        logout: () => this.toast('画布里不退出'),
      },
      thAuto: !s.theme || s.theme === 'auto' ? 'on' : '',
      thLight: s.theme === 'light' ? 'on' : '',
      thDark: s.theme === 'dark' ? 'on' : '',
      setAuto: () => this.set({ theme: 'auto', dark: false }),
      setLight: () => this.set({ theme: 'light', dark: false }),
      setDark: () => this.set({ theme: 'dark', dark: true }),
      toast: s.toast,
      hasToast: !!s.toast,
      clearToast: () => this.set({ toast: '' }),
    };
  }
}
