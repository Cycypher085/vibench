// 设置向导的画框：一个状态一框，数据都是示例。能点的按钮用 data-go 去另一框，授权那一步的「去打开」会自己走完一圈。
/* global MARKS, QR */
const DEVICE = 'Atlas';
const PROJECT = 'recipe-box';
const FILE = '~/.agents/coordinator.yaml';

// ── 小零件 ──────────────────────────────────────────────
const si = (name) => `<span class="si si-${name}"></span>`;
const ic = (name) => `<span class="ic ic-${name}"></span>`;
const logo = (agent, cls = 'sg-logo') =>
  `<svg class="${cls}" viewBox="${MARKS[agent][0]}" fill="currentColor" aria-hidden="true"><path d="${MARKS[agent][1]}"/></svg>`;
const go = (frame, words, kind = '') => `<button class="sg-btn ${kind}" data-go="${frame}">${words}</button>`;
const link = (words, frame = '') => `<button class="sg-link"${frame ? ` data-go="${frame}"` : ''}>${words}</button>`;
const cmd = (text) =>
  `<div class="sg-cmd wide"><code>${text}</code><button class="sg-btn" data-copy>复制</button></div>`;
const LEVEL = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
function model(agent, name, effort) {
  const bars = effort
    ? `<span class="sg-bars">${[2, 4, 6, 8, 10].map((h, i) => `<i class="${i < LEVEL[effort] ? 'lit' : ''}" style="height:${h}px"></i>`).join('')}</span>`
    : '';
  return `<span class="sg-model">${logo(agent, '')}${name}${bars}<span class="ef">${effort ?? '默认 effort'}</span></span>`;
}

// ── 外框 ──────────────────────────────────────────────
const STEPS = ['系统授权', 'Agent', '默认配置', '手机', '第一个 Project', '跑第一个 Coordinator'];
const FIRST = ['1-none', '2-ready', '3-both', '4-scan', '5-form', '6-before'];
/** 六步各自的状态。每步始终一行，做完也不加字，高度不变。默认：前面的都做完了，后面的还没做。 */
function stepsOf(frame) {
  return STEPS.map((name, i) => {
    const n = i + 1;
    const state = frame.steps?.[n] ?? (n < frame.step ? 'done' : n === frame.step ? 'doing' : 'todo');
    return { name, state, aside: n === 4 && state === 'todo' ? '可以跳过' : '' };
  });
}

/** 一页一步：左栏六步，中间内容，底部一条操作。 */
function page(frame, { title, lede, body, foot }) {
  const steps = stepsOf(frame);
  const list = steps
    .map(
      (s, i) =>
        `<li><button class="sg-step" ${i + 1 === frame.step ? 'aria-current="step"' : ''} data-go="${FIRST[i]}">${si(s.state)}<b>${s.name}</b>${s.aside ? `<small>${s.aside}</small>` : ''}</button></li>`,
    )
    .join('');
  const track = steps
    .map((s, i) => `<i class="${i + 1 === frame.step && s.state === 'doing' ? 'now' : s.state}"></i>`)
    .join('');
  const where = `第 ${frame.step} 步，共 6 步`;
  return `
  <div class="crd dk sg">
    <aside class="sg-left">
      <div class="dk-head"><span class="sg-brand">Vibench</span></div>
      <div class="scroll">
        <div class="sg-hello"><h2>欢迎用 Vibench</h2><p>六步设好 ${DEVICE}，最后一步会真的跑起一个 Coordinator。</p></div>
        <ol class="sg-steps">${list}</ol>
      </div>
      <footer>每一步都能点回去改。没做完也可以先离开，下次从菜单的「设置向导」回来。</footer>
    </aside>
    <div class="split"></div>
    <main class="sg-main">
      <div class="dk-head"><span>${where}</span><button class="sg-btn quiet" data-go="0-deck">以后再说</button></div>
      <div class="sg-bar">
        <div>${frame.step > 1 ? `<button class="back" data-go="${FIRST[frame.step - 2]}" aria-label="上一步">${ic('chev')}</button>` : '<span style="width:12px"></span>'}
          <button class="where">${STEPS[frame.step - 1]} <small>${frame.step} / 6</small>${ic('down')}</button>
          <button class="sg-btn quiet" data-go="0-deck">以后再说</button></div>
        <div class="sg-track">${track}</div>
      </div>
      <div class="scroll" data-scroll><div class="sg-body"><h1>${title}</h1><p class="sg-lede">${lede}</p>${body}</div></div>
      <div class="sg-foot"><div><span class="why ${foot.red ? 'red' : ''}">${foot.why ?? ''}</span>${foot.acts ?? ''}</div></div>
    </main>
  </div>`;
}
const group = (name, about, rows, aside = '') =>
  `<section class="sg-group"><header><h2>${name}</h2>${about ? `<span>${about}</span>` : ''}${aside}</header>${rows}</section>`;

// ── 第 1 步：系统授权 ────────────────────────────────────
const PERMS = {
  fda: {
    name: '完全磁盘访问',
    pane: '完全磁盘访问权限',
    on: 'Agent 能读这台 Mac 上的文件，不用一个文件夹一个文件夹地问你。',
    off: '读桌面、文稿、iCloud 云盘时会弹框。没人点，会话就一直卡着。',
    cost: '所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据。',
    done: 'Agent 能读这台 Mac 上的文件，包括邮件、信息和 Safari 数据。',
  },
  ax: {
    name: '辅助功能',
    pane: '辅助功能',
    on: 'Agent 能点按钮、输入文字，用来操作和测试桌面 App。',
    off: '桌面 App 的自动测试做不了，要你自己点一遍。',
    done: 'Agent 能操作桌面 App。',
  },
  sr: {
    name: '屏幕录制',
    pane: '屏幕与系统音频录制',
    on: 'Agent 能截屏，把做好的界面拿给你看。',
    off: '截图会失败，带截图的验收做不了。',
    done: 'Agent 能截屏。macOS 每隔一段时间会再问一次，点「允许」就好。',
  },
  auto: {
    name: '控制其他 App',
    pane: '自动化',
    on: 'Agent 能用脚本让访达等 App 做事。',
    off: '第一次用到时才弹框，没人点，等 2 分钟后失败。',
    done: 'Agent 能用脚本让访达等 App 做事。',
    asks: '“Vibench”想要控制“访达”',
  },
  net: {
    name: '本地网络',
    pane: '本地网络',
    on: 'Agent 能连你局域网里的机器。',
    off: '连不上局域网里的机器和 NAS。',
    done: 'Agent 能连你局域网里的机器。',
    asks: '“Vibench”想要查找本地网络上的设备',
    blind: '连不上局域网的机器时，再来点一次。',
  },
  dev: {
    name: '开发者工具',
    pane: '开发者工具',
    on: '新编译的程序第一次运行，不用等系统检查。',
    off: '只是慢一点，什么都不会坏。',
    done: '新编译的程序第一次运行不用等系统检查。',
    blind: '想确认的话，去系统设置里看 Vibench 的开关。',
  },
};
const settingsWindow = (pane) => `
  <div class="sg-mac" aria-hidden="true"><header><i></i><i></i><i></i><span>${pane}</span></header>
    <div class="line"><span class="app"></span>终端<span class="tgl"></span></div>
    <div class="line us"><span class="app">V</span>Vibench<span class="tgl"></span></div></div>`;
const dialog = (words) => `
  <div class="sg-mac prompt" aria-hidden="true"><span class="app">V</span><b>${words}</b>
    <div class="btns"><span>不允许</span><span class="hit">允许</span></div></div>`;

const MARK = {
  off: '<span class="mark"><span class="sg-ring"></span></span>',
  wait: `<span class="mark wait">${si('waiting_user')}</span>`,
  on: `<span class="mark on">${ic('check')}</span>`,
  na: '<span class="mark"><span class="sg-dash"></span></span>',
  unknown: `<span class="mark">${ic('ask')}</span>`,
  bad: `<span class="mark bad">${si('error')}</span>`,
};

/** 一项授权的一行。状态只在这里变成样子和文字。 */
function perm(key, state, black) {
  const p = PERMS[key];
  const facts = (extra = '') =>
    `<dl class="sg-facts wide"><dt>打开</dt><dd>${p.on}</dd><dt>不开</dt><dd>${p.off}</dd>${p.cost ? `<dt>代价</dt><dd class="cost">${p.cost}</dd>` : ''}</dl>${extra}`;
  const open = (words, kind = '') => `<button class="sg-btn ${kind}" data-open="${key}">${words}</button>`;
  const path = `系统设置 → 隐私与安全性 → ${p.pane}`;
  const row = (mark, act, rest, cls = '', hint = '') =>
    `<div class="sg-row ${cls}" data-perm="${key}">${MARK[mark]}<div class="name">${p.name}${hint ? `<small>${hint}</small>` : ''}</div><div class="act ${act[1] ?? ''}">${act[0]}</div>${rest}</div>`;
  switch (state) {
    case 'on':
      return row('on', ['已允许', 'on'], `<p class="wide">${p.done}</p>`, 'done');
    case 'wait':
      return row(
        'wait',
        [`等你在「${DEVICE}」上${p.asks ? '点「允许」' : '打开'}…`, 'wait'],
        `<div class="sg-wait wide"><div>${
          p.asks
            ? `<p>${key === 'auto' ? `「${DEVICE}」上会先后弹出两个框，控制访达和 System Events，都点<b>「允许」</b>。` : `「${DEVICE}」上弹出了一个框，点<b>「允许」</b>。`}</p><p>没看到框？在 ${path} 里打开 Vibench。</p>`
            : `<p>在「${DEVICE}」的系统设置里，打开 <b>Vibench</b> 旁边的开关。${p.blind ? '系统不让查这一项，打开后回来接着做就行。' : '打开后这里几秒内会变成「已允许」。'}</p>${
                key === 'sr'
                  ? '<p>接着 macOS 会再弹一个框，说 Vibench 要「绕过系统私有的窗口选择器」。它说的是同一件事，点「允许」。</p>'
                  : ''
              }<p>没看到？自己去 ${path}。${link('再打开一次')}</p>`
        }</div>${p.asks ? dialog(p.asks) : settingsWindow(p.pane)}</div>`,
      );
    case 'late':
      return row(
        'off',
        [open('再去打开')],
        facts(
          `<div class="sg-note wide">${ic('clock')}<span>等了 2 分钟，还没看到它打开。也可以自己去 ${path}，打开 Vibench。</span></div>`,
        ),
      );
    case 'locked':
      return row(
        'off',
        [open('去打开')],
        facts(
          `<div class="sg-note wide">${ic('alert')}<span>「${DEVICE}」锁着屏，现在弹框也看不到。先解锁，再点一次。</span></div>`,
        ),
      );
    case 'denied':
      return row(
        'off',
        [open('去设置里打开')],
        facts(
          `<div class="sg-note wide">${ic('info')}<span>之前点过「不允许」，macOS 不会再弹框。要在 ${path} 里打开。</span></div>`,
        ),
      );
    case 'na':
      return row(
        'na',
        ['不适用', 'muted'],
        '<p class="wide">Vibench 是从终端启动的，连局域网不用单独授权。</p>',
        'done',
      );
    case 'unknown':
      return row('unknown', [open(p.asks ? '去点一下' : '去打开')], facts(), '', '系统不让查开没开');
    case 'asked':
      return row('unknown', [link('再点一次')], `<p class="wide">点过了，系统不让查结果。${p.blind}</p>`, 'done');
    default:
      return row('off', [open('去打开', black ? 'go' : '')], facts());
  }
}

function permissions(frame, live) {
  const s = { fda: 'off', ax: 'off', sr: 'off', auto: 'off', net: 'unknown', dev: 'unknown', ...frame.perms, ...live };
  const must = ['fda', 'ax', 'sr'];
  const got = must.filter((k) => s[k] === 'on').length;
  const waiting = Object.values(s).includes('wait');
  const next = waiting || frame.offline ? null : must.find((k) => s[k] === 'off');
  const rows = (keys) => keys.map((k) => perm(k, s[k], k === next)).join('');
  const any = Object.values(s).some((v) => v === 'on');
  const all = got === 3;
  const stop = (html) => (frame.offline ? html.replaceAll('<button class="sg-btn ', '<button disabled class="sg-btn ') : html);
  const more = frame.more ?? '';
  return page(frame, {
    title: '先定好 Agent 在这台 Mac 上能做什么',
    lede: 'Agent 能读哪些文件、能不能截屏，取决于你给 Vibench 的权限，和你平时给终端的一样。不同的是，Vibench 里的 Agent 不会每一步都停下来问你。开关只能由你打开，也随时能在系统设置里关掉。',
    body:
      more +
      group(
        '建议打开',
        all ? '都打开了' : got ? `已允许 ${got} 项，共 3 项` : '三项都能先不开',
        stop(rows(must)),
        link('重新检查'),
      ) +
      group('趁现在点掉', '现在点，好过以后弹在没人看的时候', stop(rows(['auto', 'net']))) +
      group('可选', '', stop(rows(['dev']))) +
      '<p class="sg-tail">麦克风、摄像头、日历等现在不用给。用到时 macOS 会单独问你。</p>',
    foot: {
      why: frame.offline ? '等 Vibench 的后台重新运行，才能继续。' : all ? '' : '没打开的，以后在设备页的「系统授权」里补。',
      acts: frame.offline ? STOP : go('2-ready', any ? '继续' : '先跳过', all ? 'go' : 'next'),
    },
  });
}

// ── 第 2 步：Agent ────────────────────────────────────
const agentRow = (agent, name, cls, act, rest = '') =>
  `<div class="sg-row agent ${cls}"><span class="mark">${logo(agent)}</span><div class="name">${name}</div>${act}${rest}</div>`;
const ok = `<div class="act on">${ic('check')}可用</div>`;
const INFO = {
  claude: '<p class="wide sg-meta">2.1.212 · Max 订阅</p>',
  codex:
    '<p class="wide sg-meta">0.178.0 · ChatGPT Plus</p><p class="wide sg-after">用它运行 Coordinator 时，你写在 <code>~/.codex/AGENTS.md</code> 里的个人说明也会被读到。</p>',
  agy: '<p class="wide sg-meta">1.5.32 · Google AI Pro</p><p class="wide sg-after">用它运行 Coordinator 时，额度用完不会自动接着跑，要你回来点「再试一次」。Neon 模型需要 Google AI Pro 或 Ultra。</p>',
};
const said = (words) => `<div class="act muted">${words}</div>`;
const agents = (frame, rows, foot, aside = link('重新检查')) =>
  page(frame, {
    title: '登录你平时用的 Agent',
    lede: '一个就够。登录了几个，Coordinator 就按活儿从里面挑。',
    body: group(`「${DEVICE}」上的 Agent`, '', rows, aside),
    foot,
  });
const STOP = '<button class="sg-btn" disabled>继续</button>';

// ── 第 3 步：默认配置 ──────────────────────────────────
// 取值照 kb/plans/2026-12-17-multi-agent-router/index.md「内置配置的候选」，用的是 2026-12-17 的模型目录。
const FABLE = ['claude', 'Fable 5.2'];
const OPUS = ['claude', 'Opus 5.5'];
const SONNET = ['claude', 'Sonnet 5.5'];
const ASTRA = ['codex', 'GPT-6.3 Astra'];
const SOL = ['codex', 'GPT-6.2 Sol'];
const NEON = ['agy', 'Gemini 4 Neon'];
const HYDROGEN = ['agy', 'Gemini 4 Hydrogen'];
const LEAD = { both: SONNET, codex: [...SOL, 'medium'], agy: [...NEON, 'medium'] };
const ROLES = [
  [
    '讨论需求、查原因、写技术方案',
    'plan',
    { both: [...FABLE, 'high'], codex: [...ASTRA, 'high'], agy: [...NEON, 'high'] },
  ],
  ['做视觉设计和原型', 'design', { both: [...OPUS, 'xhigh'], codex: [...ASTRA, 'high'], agy: [...NEON, 'high'] }],
  [
    '给 Coordinator 出主意，只看不改',
    'advisor',
    { both: [...FABLE, 'high'], codex: [...ASTRA, 'high'], agy: [...NEON, 'high'] },
  ],
  ['写代码', 'develop', { both: [...ASTRA, 'medium'], codex: [...ASTRA, 'medium'], agy: [...NEON, 'medium'] }],
  ['写界面', 'ui-develop', { both: [...OPUS, 'high'], codex: [...ASTRA, 'medium'], agy: [...NEON, 'medium'] }],
  ['难的改动和重构', 'core-develop', { both: [...ASTRA, 'high'], codex: [...ASTRA, 'high'], agy: [...NEON, 'high'] }],
  [
    '结果拿不准时，再审一遍代码',
    'review',
    { both: [...OPUS, 'high'], codex: [...ASTRA, 'high'], agy: [...HYDROGEN, 'high'] },
  ],
  ['做完以后验证', 'verify', { both: [...SONNET, 'high'], codex: [...SOL, 'high'], agy: [...HYDROGEN, 'high'] }],
  [
    '杂活，比如发布、清理磁盘',
    'chore',
    { both: [...SONNET, 'high'], codex: [...SOL, 'high'], agy: [...HYDROGEN, 'high'] },
  ],
];
const SKELETON = '<span class="sg-skel"></span>';
/** 角色和模型。`who`：登录了哪几家；`none`：Coordinator 选不出模型，接口的 models 整个是 null，只剩它这一行；`busy`：模型还没查出来。 */
function roleTable(who, { none, busy } = {}) {
  const cell = (choice) => (busy ? SKELETON : model(...choice));
  const lead = (cells) =>
    `<tr class="sum"><td>和你对话，安排并跟进工作</td><td>Coordinator</td><td>${cells}</td></tr>`;
  if (none)
    return `<table class="sg-table"><tbody>${lead('<span class="red">没有能用的模型</span>')}</tbody></table>`;
  return `<table class="sg-table"><tbody>
    ${lead(cell(LEAD[who]))}
    ${ROLES.map(([work, role, by]) => `<tr><td>${work}</td><td>${role}</td><td>${cell(by[who])}</td></tr>`).join('')}
    <tr><td>没有分工的 Worker</td><td>Worker</td><td>${cell(LEAD[who])}</td></tr></tbody></table>`;
}
const YAML = `<i># Vibench 的 Coordinator 配置，对这台 Mac 上所有的 Project 生效。
# 管什么：Coordinator 和它派出的 Worker 各用什么模型、怎么分工。
# 怎么选：每一行从左到右，用第一个能用的模型。以后多登录一家，会自动用上。
# 怎么改：直接对 Coordinator 说，或者自己编辑这个文件。
# 删掉这个文件，就回到 Vibench 内置的配置。</i>
coordinator:
  models: [sonnet, sol/medium, gemini-neon/medium, gemini-hydrogen/high]
  read_project: false
  notify: true
worker:
  models: [sonnet, sol/medium, gemini-neon/medium, gemini-hydrogen/high]
roles:
  - name: plan
    description: Discuss and write the tech plan.
    models: [fable/high, astra/high, gemini-neon/high, gemini-hydrogen/high]
  …`;
const fileCard = (kind) => {
  const card = (cls, act, words, extra = '') =>
    `<div class="sg-file ${cls}">${ic('doc')}<code>${FILE}</code>${act}<p>${words}</p>${extra}</div>`;
  const red = (words) => `<span class="red">${words}</span>`;
  if (kind === 'kept') return card('', '', '你已经有这个文件，上面的表是按它算出来的。Vibench 不会改它。');
  if (kind === 'broken')
    return card(
      'red',
      link('重新检查'),
      `${red('第 12 行写错了：roles 里的 review 没有 description。')}这份文件暂时用不上，上面的表是内置配置。可以先继续，第一个 Coordinator 会先提出帮你修好它。`,
    );
  if (kind === 'nomodel')
    return card(
      'red',
      link('重新检查'),
      `${red('你的文件给 Coordinator 只写了 sonnet，已登录的 Codex 里没有它。')}登录有它的那一家（Claude Code 没登录，Antigravity 没装），或者在这一行后面加上 Codex 的模型。<span class="sg-act">${go('2-ready', '去登录', 'go')}</span>`,
    );
  if (kind === 'failed')
    return card('red', '', `${red('没写进去：~/.agents 这个文件夹没有写入权限。')}改好权限再试一次。`);
  return card(
    '',
    '<button class="sg-link" data-yaml>看看内容</button>',
    '点「就用这些」会新建这个文件，写进整份配置，没登录的几家也在里面。最后一步会带你试着改一次。',
    `<pre class="sg-yaml" hidden>${YAML}</pre>`,
  );
};
const USE = go('4-scan', '就用这些', 'go');
const HELD = '<button class="sg-btn" disabled>就用这些</button>';
const NEW_FILE = { why: `会新建 <code>${FILE}</code>`, acts: USE };
const LATER = '之后可以让 Coordinator 随时调整。';
/** 每种情况：登录了哪几家、开场一句、底部一条。 */
const CONFIG = {
  new: { who: 'both', foot: NEW_FILE },
  codex: { who: 'codex', only: 'Codex', foot: NEW_FILE },
  agy: { who: 'agy', only: 'Antigravity', foot: NEW_FILE },
  loading: {
    who: 'both',
    busy: true,
    lede: '正在查每个角色能用哪个模型，第一次可能要二十几秒。',
    foot: { why: '查完就能继续。', acts: HELD },
  },
  kept: {
    who: 'both',
    lede: `这是你自己的配置，在这台 Mac 上会这样用。${LATER}`,
    foot: { why: '用你已有的配置，不改文件', acts: USE },
  },
  broken: { who: 'both', foot: { why: '先用内置配置，不改你的文件', acts: USE } },
  partial: {
    who: 'codex',
    late: 'Claude Code',
    lede: `Claude Code 还没有答复，下面先按 Codex 排。它能用的话，有几行会换成它的模型。${LATER}`,
    foot: NEW_FILE,
  },
  nomodel: {
    who: 'codex',
    none: true,
    lede: '这是你自己的配置。先给 Coordinator 一个能用的模型，才排得出其他角色用什么。',
    foot: { why: 'Coordinator 有了能用的模型才能继续。', acts: HELD },
  },
  failed: {
    who: 'both',
    foot: { why: '配置文件没写进去，这一步还没完成', red: true, acts: go('4-scan', '再试一次', 'go') },
  },
};
function defaults(frame) {
  const { who, only, late, lede, none, busy, foot } = CONFIG[frame.kind];
  return page(frame, {
    title: '什么活，用什么模型',
    lede:
      lede ??
      (only
        ? `现在只登录了 ${only}，所以都用它的模型。以后再登录别的 Agent，会自动按配置里的先后选用。${LATER}`
        : `按你登录的 Claude Code 和 Codex 排好了。看一眼，觉得行就用。${LATER}`),
    body:
      group('Coordinator 和它派出的 Worker', '', roleTable(who, { none, busy }), late ? link('重新检查') : '') +
      fileCard(frame.kind),
    foot,
  });
}
// ── 第 4 步：手机 ────────────────────────────────────
function phone(frame) {
  const row = (state, name, words, act = '') =>
    `<div class="sg-row ${state === 'later' ? 'later' : ''}">${{ now: MARK.wait, done: MARK.on, later: MARK.off }[state]}<div class="name">${name}</div><div class="act">${act}</div>${words ? `<p class="wide">${words}</p>` : ''}</div>`;
  const scanned = frame.kind === 'linked';
  if (frame.kind === 'none')
    return page(frame, {
      title: '在手机上看进展、做决定',
      lede: '手机经 Vibench 的中转连到这台 Mac，内容全程加密，中转看不到。用它需要一个邀请码。',
      body: group(
        '先让这台 Mac 加入中转',
        '',
        `<div class="sg-row"><span class="mark">${ic('info')}</span><div class="name">有邀请码</div><div class="act"></div><p class="wide">在「${DEVICE}」的终端里运行，按提示输入邀请码。加入以后，这一页会自己变成二维码。</p>${cmd('vibench relay join')}</div>
        <div class="sg-row">${MARK.off}<div class="name">没有邀请码</div><div class="act"></div><p class="wide">先跳过。在这台 Mac 的浏览器里，Vibench 什么都能做。</p></div>`,
      ),
      foot: { why: '以后拿到邀请码，从账号页的「连接新设备」接着做。', acts: go('5-form', '先跳过', 'next') },
    });
  return page(frame, {
    title: '在手机上看进展、做决定',
    lede: 'Coordinator 有事问你时，手机会收到通知，点开就能回答。',
    body: `<div class="sg-pair"><figure><div class="sg-qr ${scanned ? 'used' : ''}">${QR}</div><figcaption>${scanned ? `二维码已经用过。${link('连另一台手机')}` : `15 分钟内有效，只能用一次。${link('换一个')}`}</figcaption></figure><div>
      ${row(scanned ? 'done' : 'now', scanned ? 'iPhone 已连上' : '用 iPhone 的相机扫这个码', scanned ? '通行密钥已登记，以后用面容 ID 登录。' : '在手机上打开网页，按提示登记一把通行密钥。以后用面容 ID 登录，不用记密码。')}
      ${row(scanned ? 'now' : 'later', '加到主屏幕，打开通知', scanned ? '在 Safari 的分享菜单里点「添加到主屏幕」，再从主屏幕打开它，点「打开通知」。iPhone 只给主屏幕上的网页发通知。' : '')}
      ${row('later', '收一条测试通知', scanned ? '手机上打开通知以后再发。' : '', scanned ? '<button class="sg-btn" disabled>发一条</button>' : '')}
    </div></div>`,
    foot: scanned
      ? { why: '通知可以以后再开。', acts: go('5-form', '继续', 'go') }
      : { why: '以后从账号页的「连接新设备」也能连。', acts: go('5-form', '先跳过', 'next') },
  });
}

// ── 第 5 步：第一个 Project ──────────────────────────────
function project(frame) {
  const bad = frame.kind === 'nogit';
  const done = frame.kind === 'added';
  const body = done
    ? group(
        '已添加',
        '',
        `<div class="sg-row">${MARK.on}<div class="name">${PROJECT} <small>main</small></div><div class="act"></div><p class="wide">${DEVICE} · ~/code/${PROJECT}</p></div>`,
      )
    : `<label class="sg-field ${bad ? 'bad' : ''}"><span>仓库所在的文件夹</span><div><input value="${bad ? `~/code/${PROJECT}` : ''}" placeholder="~/code/my-app"><button class="sg-btn go" data-go="${bad ? '5-added' : '5-nogit'}">${bad ? '再试一次' : '添加'}</button></div>
        <small>${bad ? '' : '在访达里选中文件夹，按 ⌥⌘C 就能复制它的路径。'}</small></label>
      ${bad ? `<div class="sg-note red">${ic('alert')}<span>这个文件夹还不是 git 仓库。在终端里运行下面这条，再试一次。</span></div>${cmd(`git -C ~/code/${PROJECT} init`)}` : ''}`;
  return page(frame, {
    title: '选一个你熟悉的 Project',
    lede: 'Project 就是这台 Mac 上的一个 git 仓库。下一步 Coordinator 会去读它，选一个你熟悉的，它说得对不对你一眼就能看出来。',
    body,
    foot: done
      ? { why: '', acts: go('6-before', '继续', 'go') }
      : { why: '添加一个 Project 才能继续。', acts: '<button class="sg-btn" disabled>继续</button>' },
  });
}

// ── 第 6 步：开始前 ────────────────────────────────────
const ASK = `派一个 Worker 读一遍这个仓库，告诉我它是做什么的、怎么运行、怎么跑测试。不要改任何文件。
做完以后，告诉我 Coordinator 的配置文件在哪、现在每个角色用什么模型，再问我要不要改。`;
function before(frame) {
  return page(frame, {
    title: '跑起第一个 Coordinator',
    lede: '你对 Coordinator 说要做什么，它派 Worker 去做，再把结果带回来。下面这段话已经替你写好，可以改。',
    body: `<div class="dk-start-box"><div class="dk-start-tags"><span class="dk-start-tag"><span title>${PROJECT}</span></span></div><textarea rows="3">${ASK}</textarea>
        <div class="dk-start-tools"><span class="dk-start-space"></span><button class="dk-start-go" data-go="6-running">开始 <kbd>↵</kbd></button></div></div>
      <ol class="sg-plan"><li><span>${ic('bot')}</span><span><b>派一个 Worker 去读仓库。</b>你能在旁边看它读到哪了。</span></li>
        <li><span>${ic('in')}</span><span><b>把结果带回来。</b>这个仓库做什么、怎么运行、怎么跑测试。</span></li>
        <li><span>${ic('ask')}</span><span><b>问你要不要改配置。</b>不改也行，不影响设置完成。</span></li></ol>`,
    foot: { why: '会用掉一点 Claude Code 的额度。这一步不能跳过，跑过一次才知道前面都设对了。' },
  });
}

// ── 第 6 步：真的工作页 ─────────────────────────────────
const sec = (name, body) =>
  `<section class="sec"><button class="sec-h">${name} ${ic('down')}</button>${body}</section>`;
const empty = (words) => `<p class="sec-empty">${words}</p>`;
const worker = (name) => `<button class="wn">${name}</button>`;
function strip(kind, mobile) {
  const x = '<button class="x" aria-label="关掉">×</button>';
  if (kind === 'running')
    return `<div class="sg-strip">${si('doing')}<b>设置向导 · 最后一步</b><p>Coordinator 派了一个 Worker 去读仓库，等它回来。</p><div class="acts">${go('6-before', '回到向导', 'quiet')}</div></div>`;
  if (kind === 'failed')
    return `<div class="sg-strip red">${si('error')}<b>没跑起来：Claude Code 的额度用完了</b><p>15:40 恢复。等到那时再试，或者现在换一个 Agent。</p><div class="acts">${go('2-ready', '换个 Agent')}${go('6-running', '再试一次', 'go')}</div></div>`;
  return `<div class="sg-strip end">${ic('check')}<b>设置完成</b><p>以后在首页写一句话就能开工。${mobile ? '' : `手机还没连，想连时去${link('账号页')}。`}</p><div class="acts">${go('6-done', '看配置', 'quiet')}${go('0-done', '去首页')}${x}</div></div>`;
}
const REPLY = `<p><strong>recipe-box 是一个家庭菜谱的网页应用</strong>，Next.js 加 SQLite，能从网页导入菜谱、按手头的食材找菜。</p>
  <ul><li>运行：<code>pnpm install</code>，再 <code>pnpm dev</code>，打开 localhost:3000</li><li>测试：<code>pnpm test</code>，62 个用例。端到端的是 <code>pnpm e2e</code></li>
  <li>README 漏了一步：要先复制 <code>.env.example</code>，不然第一次跑会报错</li></ul>
  <p>没有改任何文件。</p>
  <h3>Coordinator 的配置</h3>
  <p>文件在 <code>${FILE}</code>，对这台 Mac 上所有的 Project 生效。现在是这样分的：</p>
  <div class="tbl"><table><thead><tr><th>做什么</th><th>角色</th><th>模型</th></tr></thead><tbody>
  <tr><td>和你对话、安排工作</td><td>Coordinator</td><td>Sonnet 5.5</td></tr>
  <tr><td>方案、设计、出主意</td><td>plan、design、advisor</td><td>Fable 5.2、Opus 5.5</td></tr>
  <tr><td>写代码</td><td>develop、core-develop、ui-develop</td><td>GPT-6.3 Astra、Opus 5.5</td></tr>
  <tr><td>审查和验证</td><td>review、verify</td><td>Opus 5.5、Sonnet 5.5</td></tr>
  <tr><td>杂活</td><td>chore</td><td>Sonnet 5.5</td></tr></tbody></table></div>
  <p>想改就直接说，比如「写代码都用 Opus 5.5」，我派一个 Worker 去改文件。</p>`;
const PANEL = `<div class="apn-anchor"><section class="apn"><header class="qp-head"><span class="qp-origin">Coordinator 问了 1 个问题</span><button class="qp-ic" data-go="6-done" aria-label="收起">×</button></header>
  <div class="qp-low"><div class="qp-pages"><section class="qp-page" data-shown><h3 class="qp-title">要不要改现在的配置？</h3><p class="qp-impact">不影响这次的结果，以后随时能改。</p><div class="qp-opts">
  ${[
    ['A', '先不改', '就用现在这份'],
    ['B', '换某个角色的模型', '在下面写哪个角色、换成什么'],
    ['C', `给 ${PROJECT} 单独存一份`, '写进它的 .agents/coordinator.yaml，只对这个 Project 生效'],
  ]
    .map(
      ([k, l, d], i) =>
        `<button class="opt qp-opt ${i ? '' : 'chosen'}"><span class="key">${k}</span><span class="o-words"><span class="o-label">${l}</span><span class="o-desc">${d}</span></span></button>`,
    )
    .join('')}</div></section></div>
  <footer class="qp-foot"><div class="qp-bar"><button class="qp-btn">补充说明</button><span class="grow"></span><button class="qp-btn solid" data-go="6-done">核对答案</button></div></footer></div></section></div>`;
function work(frame, mobile) {
  const running = frame.kind === 'running';
  const failed = frame.kind === 'failed';
  const done = !running && !failed;
  const mine = `<div class="ub-wrap"><div class="ub">${ASK}</div></div>`;
  const opened = `<div class="th-turn"><div class="th-acts"><div class="th-row mk">${ic('bot')}<span class="bd"><span class="ln"><span class="t">创建 ${worker('read-repo')}<span class="role">chore</span><span class="model">· Sonnet 5.5</span></span></span><span class="sub">读一遍仓库，说清做什么、怎么运行、怎么跑测试</span></span></div></div>
      <div class="reply"><p>派了 read-repo 去读，读完告诉你。</p></div></div>`;
  const back = `<div class="th-turn"><button class="th-row">${ic('in')}<span class="bd"><span class="ln"><span class="who">read-repo</span><span class="t">读完了：家庭菜谱的网页应用，Next.js 加 SQLite</span></span></span></button>
      <div class="th-acts"><section class="gcard open" data-go="6-ask"><div class="g-head">Coordinator 问了 1 个问题</div><ul class="g-rows"><li class="g-row">${si('waiting_user')}<span class="id">Q1</span><span class="g-words"><span class="g-q">要不要改现在的配置？</span></span></li></ul><button class="g-go" data-go="6-ask">去回答</button></section></div>
      <div class="reply">${REPLY}</div></div>`;
  const stopped = `<div class="th-turn"><div class="th-acts"><div class="th-row err">${ic('alert')}<span class="bd"><span class="ln"><span class="t">没有回复：Claude Code 的额度用完了，15:40 恢复</span></span></span></div></div></div>`;
  const thread = mine + (failed ? stopped : opened) + (done ? back : '');
  const bar = `<button class="ask" data-go="6-ask">${si('waiting_user')}<span class="ask-t"><span class="w">Coordinator 问了 1 个问题：</span>要不要改现在的配置？</span><span class="ask-tm">刚刚</span></button>`;
  const need = `<button class="mob-need" data-go="6-ask"><span class="mob-copy"><strong>要不要改现在的配置？</strong><small>已等 1 分钟</small></span><b>回答</b></button>`;
  const phoneDock = `<div class="dock"><div class="dock-in">${done ? need : ''}<div class="composer"><button class="mob-icon mob-attach">${ic('plus')}</button><textarea rows="1" placeholder="对 Coordinator 说…"></textarea><button class="mob-send" disabled>${ic('send')}</button></div></div></div>`;
  const dock = mobile ? phoneDock : `<div class="dock"><div class="dock-in">${frame.kind === 'ask' ? PANEL : done ? `<div class="asks">${bar}</div>` : ''}<div class="composer"><textarea rows="1" placeholder="说要做的事，或者问进展"></textarea></div></div></div>`;
  const state = running ? '等 1 个 Worker' : failed ? '<span class="red">在等额度</span>' : '';
  const center = `<main class="col center"><div class="head">${mobile ? `<button class="ib link" data-go="0-deck">${ic('home')}</button>` : ''}<button class="title-btn"><span>${done ? '认识 recipe-box' : '新的 Coordinator'}</span>${ic('down')}</button><span class="rstate">${state}</span></div>${strip(done ? 'done' : frame.kind, mobile)}<div class="scroll th-scroll" data-scroll><div class="th">${thread}${frame.kind === 'ask' ? '<div class="apn-space"></div>' : ''}</div></div>${dock}</main>`;
  if (mobile) return `<div class="crd mobile" ${frame.kind === 'ask' ? 'data-surface="answer"' : ''}>${center}${frame.kind === 'ask' ? `<div class="mob-tray">${PANEL.replace('<div class="apn-anchor">', '').replace(/<\/div>$/, '')}</div>` : ''}</div>`;
  const tasks = failed
    ? empty('Coordinator 拆出的 Task 会出现在这里')
    : `<div class="rows"><button class="row"><span class="ico">${si(done ? 'done' : 'doing')}</span><span class="main"><span class="t1"><span class="id">T1</span>读一遍 recipe-box</span></span></button></div>`;
  const list = failed
    ? empty('还没有 Worker')
    : done
      ? `<section class="grp"><button class="sec-h">空闲 <span class="n">· 1</span> ${ic('down')}</button><button class="row w"><span class="ico">${si('idle')}</span><span class="main"><span class="t1"><span class="nm">read-repo</span><span class="role">chore</span><span class="model">· sonnet-5-5</span></span><span class="t2">读完了：家庭菜谱的网页应用，Next.js 加 SQLite</span></span><span class="tm">1m</span></button></section>`
      : `<section class="grp"><button class="sec-h">工作中 <span class="n">· 1</span> ${ic('down')}</button><button class="row w"><span class="ico">${si('working')}</span><span class="main"><span class="t1"><span class="nm">read-repo</span><span class="role">chore</span><span class="model">· sonnet-5-5</span></span><span class="t2 step-line"><span class="tool">Read</span><span class="arg">package.json</span></span></span><span class="tm">40s</span></button></section>`;
  return `<div class="crd">
    <aside class="col left"><div class="head"><nav class="crumbs"><button class="ib link" data-go="0-deck">${ic('home')}</button><span class="sep">›</span><span class="ib on">${ic('coord')}</span></nav></div>
      <div class="scroll lbody">${sec('Status', done ? '<div class="st"><p class="st-sum">读完了仓库，没有改文件。</p><p class="st-next"><span class="lbl">下一步</span>等你说要不要改配置，或者说下一件事。</p></div>' : empty('Coordinator 写了 Status 会出现在这里'))}${sec('Flags', empty('没有 Flag'))}${sec('Tasks', tasks)}${sec('Decisions', empty('还没有 Decision'))}${sec('Artifacts', empty('Worker 交的文件会出现在这里'))}</div></aside>
    <div class="split"></div>${center}<div class="split"></div>
    <aside class="col right"><div class="head"><span class="rh-t">Workers</span></div><div class="scroll wklist">${list}</div></aside></div>`;
}

// ── 向导外面：首页 ────────────────────────────────────
function deck(frame, mobile) {
  const finished = frame.kind === 'done';
  const opened = frame.kind === 'menu';
  const card = finished
    ? ''
    : `<div class="sg-card"><b>设置还差 2 步</b><p>添加第一个 Project，跑第一个 Coordinator</p>${go('5-form', '接着设置')}<button class="x" aria-label="关掉这张卡片">×</button></div>`;
  const menu = !opened
    ? ''
    : `<div class="dk-menu" style="position:absolute;top:46px;right:${mobile ? 8 : 12}px"><div role="menuitem"><span class="dk-avatar">A</span><span class="dk-user">alex<small>本机</small></span></div><div role="menuitem" class="dk-connection"><span></span>本机入口</div><div role="separator"></div>
      <div role="menuitem" data-go="5-form" data-highlighted>${ic('tasks')}设置向导<small>还差 2 步</small></div><div role="separator"></div><div role="menuitem">${ic('file')}存储</div><div role="separator"></div><div role="menuitem">${ic('home')}Signal Box<small>旧版</small></div></div>`;
  const button = `<button class="dk-menu-button" ${opened ? 'data-state="open"' : 'data-go="0-menu"'}>☰ ${ic('down')}</button>`;
  if (mobile)
    return `<div class="crd dk home mobile"><section class="col left" style="position:relative"><div class="head"><h1 class="grow">Coordinator</h1>${button}</div><div class="scroll lbody"><div style="margin-top:14px">${card}</div><h2>等你处理 <span>${finished ? 1 : 0}</span></h2><p class="c3">${finished ? '要不要改现在的配置？' : '没有在等你的事'}</p><h2>Coordinator <span>${finished ? 1 : 0}</span></h2><p class="c3">${finished ? '认识 recipe-box' : '还没有 Coordinator'}</p></div>${menu}</section></div>`;
  const rowOf = (icon, t1, t2, tm) =>
    `<button class="row" data-go="6-ask"><span class="ico">${si(icon)}</span><span class="main"><span class="t1">${t1}</span><span class="t2">${t2}</span></span><span class="tm">${tm}<span>${PROJECT}</span></span></button>`;
  const center = finished
    ? `<div class="dk-dock"><div class="dk-start-box"><textarea rows="2" placeholder="写一句话，回车开一个 Coordinator"></textarea><div class="dk-start-tools"><button>选项</button><span class="dk-start-space"></span><button>记成 Issue <kbd>⌘↵</kbd></button><button class="dk-start-go">开工 <kbd>↵</kbd></button></div></div></div>
      <div class="dk-scroll"><div class="dk-execution"><section class="dk-list dk-waits"><h2 class="dk-h">等你处理</h2>${rowOf('waiting_user', 'Q1 要不要改现在的配置？', '认识 recipe-box', '刚刚')}</section><section class="dk-list"><h2 class="dk-h">进行中的 Coordinator</h2>${rowOf('waiting_user', '认识 recipe-box', '没有在工作的 · <span class="amber">等你 1</span>', '刚刚')}</section></div></div>`
    : `<div class="dk-dock">${card}</div><div class="dk-scroll"><div class="dk-zero" style="padding-top:84px"><h2>先添加一个 Project</h2><p>Project 是你机器上的一个代码仓库。添加之后，在这里写一句话就能开一个 Coordinator，也能随手记 Issue。</p><button>＋ 添加 Project</button></div></div>`;
  const cell = (name, on) =>
    `<div class="dk-cell" ${on ? 'aria-current="page"' : ''}><span class="dk-name">${name}</span><span class="dk-counts"><span class="amber">等你 1</span></span></div>`;
  const left = finished
    ? `<div class="dk-cells">${cell('全部', true)}${cell(PROJECT)}</div><div class="dk-rule" style="margin-top:22px"></div><h2 class="dk-h">Issue</h2><p class="dk-empty">没有 open 的 Issue。</p>`
    : '<div class="dk-empty"><strong>还没有 Project</strong><br>Issue 和 Coordinator 都记在 Project 下面。</div>';
  return `<div class="crd dk" style="grid-template-columns:300px 1px minmax(0,1fr) 1px 300px"><aside class="dk-side dk-left"><div class="dk-panel"><div class="dk-head">${ic('home')}</div><div class="dk-scroll">${left}</div></div></aside><div class="dk-divider"></div>
    <main class="dk-center"><div class="dk-content"><div class="dk-head"><h1>全部</h1><span class="dk-location">${finished ? 1 : 0} 个 Project</span>${button}</div>${center}</div>${menu}</main><div class="dk-divider"></div>
    <aside class="dk-side dk-right"><div class="dk-panel"><div class="dk-head">统计</div><div class="dk-scroll"><p class="dk-empty">有了 Project 之后，这里是它的工作量。</p></div></div></aside></div>`;
}

// ── 画框的清单 ────────────────────────────────────────
const partly = { 1: 'dropped' };
const skippedPhone = { 4: 'dropped' };
const CONFIG_WARN = `<section class="sg-group"><header><h2>先处理这个</h2></header><div class="sg-row">${MARK.bad}<div class="name">Codex 的配置文件</div><div class="act"><button class="sg-btn go" data-open="fda">去允许</button></div><p class="wide">它在 iCloud 云盘里，Vibench 还读不了。Codex 的会话一开就会卡住。打开「完全磁盘访问」就好，或者在弹框里单独允许 iCloud 云盘。</p></div></section>`;

const OFFLINE = `<div class="sg-note red" style="margin-top:24px">${ic('alert')}<span>「${DEVICE}」上的 Vibench 后台没在运行，现在查不了也改不了。在终端里运行下面这条，这一页会自己恢复。</span></div>${cmd('vibench service start dispatcher')}`;

const FRAMES = [
  {
    id: '1-none',
    step: 1,
    name: '一项都没开',
    note: '第一次登录看到的就是这一页。每项说三句：打开能做什么，不开会坏掉什么，有代价的写代价。黑按钮只有一个，从第一项开始。',
    draw: permissions,
  },
  {
    id: '1-wait',
    step: 1,
    name: '等你去 Mac 上打开',
    note: '点了「去打开」。这一行变琥珀色，右边画出你在系统设置里会看到的那一行。几秒后自己变成「已允许」。',
    perms: { fda: 'wait' },
    draw: permissions,
  },
  {
    id: '1-screen',
    step: 1,
    name: '屏幕录制，多一个框',
    note: '屏幕录制之后 macOS 会再弹一个措辞吓人的框，提前说清楚它是同一件事。',
    perms: { fda: 'on', ax: 'on', sr: 'wait' },
    draw: permissions,
  },
  {
    id: '1-ask',
    step: 1,
    name: '会弹框的那种',
    note: '控制其他 App 和本地网络是直接弹框，示意图换成弹框。',
    perms: { fda: 'on', ax: 'on', sr: 'on', auto: 'wait' },
    draw: permissions,
  },
  {
    id: '1-all',
    step: 1,
    name: '都好了',
    note: '已允许的收成两行，只留一句它能做什么。「继续」变成黑的。',
    perms: { fda: 'on', ax: 'on', sr: 'on', auto: 'on', net: 'asked' },
    draw: permissions,
  },
  {
    id: '1-odd',
    step: 1,
    name: '打不开的几种',
    note: '一页放齐特殊情况：锁屏、等了 2 分钟没动静、之前拒绝过、不适用，以及会让会话卡住的配置文件。',
    perms: { fda: 'locked', ax: 'late', sr: 'on', auto: 'denied', net: 'na' },
    more: CONFIG_WARN,
    draw: permissions,
  },
  {
    id: '1-offline',
    step: 1,
    name: '后台没在运行',
    note: '整个向导都要靠这台 Mac 上的后台，所以第 1、2、3、5 步都用这一条红的，按钮全停。上次查到的状态留着。',
    perms: { fda: 'on' },
    offline: true,
    more: OFFLINE,
    draw: permissions,
  },
  {
    id: '2-ready',
    step: 2,
    name: '有一个能用',
    note: '有一个可用就能继续。没装的收成一行，不催你都装上。',
    draw: (f) =>
      agents(
        f,
        agentRow('claude', 'Claude Code', '', ok, INFO.claude) +
          agentRow('codex', 'Codex', '', ok, INFO.codex) +
          agentRow('agy', 'Antigravity', 'off', `<div class="act muted">没装 ${link('怎么装', '2-none')}</div>`),
        {
          why: '',
          acts: go('3-both', '继续', 'go'),
        },
      ),
  },
  {
    id: '2-all',
    step: 2,
    name: '三家都登录了',
    note: '每家用它当主会话时有什么不一样，写在版本下面。没有不一样的就不写。',
    draw: (f) =>
      agents(
        f,
        agentRow('claude', 'Claude Code', '', ok, INFO.claude) +
          agentRow('codex', 'Codex', '', ok, INFO.codex) +
          agentRow('agy', 'Antigravity', '', ok, INFO.agy),
        { why: '', acts: go('3-both', '继续', 'go') },
      ),
  },
  {
    id: '2-none',
    step: 2,
    name: '一个都没有',
    note: '三家都展开，给能复制的命令。从终端切回这一页会自动重新检查。',
    steps: partly,
    draw: (f) =>
      agents(
        f,
        agentRow(
          'claude',
          'Claude Code',
          '',
          said('没登录'),
          `<p class="wide">已经装好了，还差登录。在「${DEVICE}」的终端里运行，按提示登录：</p>${cmd('claude')}<p class="wide sg-after">没有订阅？${link('改用 API Key')}，它只能跑单独开的 Issue。</p>`,
        ) +
          agentRow(
            'codex',
            'Codex',
            '',
            said('没装'),
            `<p class="wide">在终端里运行，装好后再运行 <code>codex login</code>。</p>${cmd('npm install -g @openai/codex')}`,
          ) +
          agentRow(
            'agy',
            'Antigravity',
            '',
            said('没装'),
            `<p class="wide">先装 Antigravity CLI，再运行 <code>agy login</code>。${link('安装说明')}</p>`,
          ),
        { why: '至少登录一个 Agent 才能继续。', acts: STOP },
      ),
  },
  {
    id: '2-odd',
    step: 2,
    name: '查不出来的两种',
    note: '没有答复、在等系统授权。每一种都说原因，给下一步。',
    steps: partly,
    draw: (f) =>
      agents(
        f,
        agentRow(
          'claude',
          'Claude Code',
          '',
          said('没有答复'),
          `<p class="wide">可能是网络不通。现在没有设代理，需要的话换成你的代理地址运行：</p>${cmd('vibench config set dispatcher.claude_proxy http://127.0.0.1:7890')}`,
        ) +
          agentRow(
            'codex',
            'Codex',
            '',
            `<div class="act">${go('1-odd', '去第 1 步允许')}</div>`,
            '<p class="wide">它的配置文件在 iCloud 云盘里，Vibench 还读不了，所以查不出登录了没有。</p>',
          ) +
          agentRow('agy', 'Antigravity', 'off', `<div class="act muted">没装 ${link('怎么装', '2-none')}</div>`),
        { why: '至少登录一个 Agent 才能继续。', acts: STOP },
      ),
  },
  {
    id: '2-key',
    step: 2,
    name: '有一个，但还不能当主会话',
    note: '只有 Claude 的 API Key。它不是没用，所以先说能做什么，再说还差什么。',
    steps: partly,
    draw: (f) =>
      agents(
        f,
        agentRow(
          'claude',
          'Claude Code',
          '',
          said('只有 API Key'),
          `<p class="wide">单独开的 Issue 能用它跑，Coordinator 还不行。在终端里登录 Claude 订阅，或者登录下面任意一个。</p>${cmd('claude')}`,
        ) +
          agentRow(
            'codex',
            'Codex',
            '',
            said('没登录'),
            `<p class="wide">已经装好了，还差登录。在终端里运行：</p>${cmd('codex login')}`,
          ) +
          agentRow('agy', 'Antigravity', 'off', `<div class="act muted">没装 ${link('怎么装', '2-none')}</div>`),
        { why: '还不能运行 Coordinator，请再登录一个。', acts: STOP },
      ),
  },
  {
    id: '2-checking',
    step: 2,
    name: '正在检查',
    note: '第一次检查可能要二十几秒。先出来的先显示，不等最慢的那个。',
    steps: partly,
    draw: (f) => {
      const spin = `<div class="act">${si('working')}正在检查</div>`;
      return agents(
        f,
        agentRow('claude', 'Claude Code', '', ok, INFO.claude) +
          agentRow('codex', 'Codex', '', spin) +
          agentRow('agy', 'Antigravity', '', spin),
        { why: '', acts: go('3-both', '继续', 'go') },
        '',
      );
    },
  },
  {
    id: '3-both',
    step: 3,
    name: '登录了两家',
    note: '先说干什么活，再说角色名和模型。下面的文件卡写明会新建哪个文件，能先看内容。',
    kind: 'new',
    draw: defaults,
  },
  {
    id: '3-codex',
    step: 3,
    name: '只登录了 Codex',
    note: '每一行都是 Codex 的模型。',
    kind: 'codex',
    draw: defaults,
  },
  {
    id: '3-agy',
    step: 3,
    name: '只登录了 Antigravity',
    note: '同一张表，换成 Antigravity 的模型。',
    kind: 'agy',
    draw: defaults,
  },
  {
    id: '3-loading',
    step: 3,
    name: '还在查',
    note: '活和角色名先出来，模型一格一格留着位置。查完才能点「就用这些」。',
    kind: 'loading',
    draw: defaults,
  },
  {
    id: '3-partial',
    step: 3,
    name: '有一家没答复',
    note: '先按问到的排，说清楚没算谁。写进文件的是整份配置，所以不拦。',
    kind: 'partial',
    draw: defaults,
  },
  {
    id: '3-kept',
    step: 3,
    name: '已经有配置文件',
    note: '不动用户的文件，只显示按它算出来的结果。',
    kind: 'kept',
    draw: defaults,
  },
  {
    id: '3-broken',
    step: 3,
    name: '已有的文件写错了',
    note: '写明哪一行错，仍然可以继续。',
    kind: 'broken',
    draw: defaults,
  },
  {
    id: '3-nomodel',
    step: 3,
    name: '已有的文件选不出模型',
    note: '文件没写错，但里面给 Coordinator 的模型这台 Mac 都用不了，其他角色也就排不出来。现在拦住，好过最后一步才跑不起来。',
    kind: 'nomodel',
    draw: defaults,
  },
  {
    id: '3-failed',
    step: 3,
    name: '写不进去',
    note: '红的只有文件卡和底部那句话，按钮换成「再试一次」。',
    kind: 'failed',
    draw: defaults,
  },
  {
    id: '4-scan',
    step: 4,
    name: '等手机扫码',
    note: '二维码和三件事并排。现在要做的那件是琥珀色，后面的先只写名字。',
    kind: 'scan',
    draw: phone,
  },
  {
    id: '4-linked',
    step: 4,
    name: '连上了',
    note: '连上就算这一步完成，通知可以以后再开。',
    kind: 'linked',
    steps: { 4: 'done' },
    draw: phone,
  },
  { id: '4-none', step: 4, name: '没加入中转', note: '没有邀请码的人一眼看到可以跳过。', kind: 'none', draw: phone },
  {
    id: '5-form',
    step: 5,
    name: '填路径',
    note: '只问一件事：文件夹在哪。名字和设备不问，添加以后能改。',
    kind: 'form',
    steps: skippedPhone,
    draw: project,
  },
  {
    id: '5-nogit',
    step: 5,
    name: '不是 git 仓库',
    note: '给命令，不替用户执行。',
    kind: 'nogit',
    steps: skippedPhone,
    draw: project,
  },
  {
    id: '5-added',
    step: 5,
    name: '已添加',
    note: '从菜单回来时也是这一框。',
    kind: 'added',
    steps: { ...skippedPhone, 5: 'done' },
    draw: project,
  },
  {
    id: '6-before',
    step: 6,
    name: '开始前',
    note: '就是首页的输入框，话已经写好。底部没有按钮，只有「开始」。',
    steps: skippedPhone,
    draw: before,
  },
  {
    id: '6-running',
    step: 6,
    name: '在跑',
    note: '真的工作页，只在中间栏顶上多一条，说现在在等什么。',
    kind: 'running',
    draw: work,
  },
  {
    id: '6-done',
    step: 6,
    name: '有结果，设置完成',
    note: '顶上：做完了。中间：先讲仓库，再讲配置。底下：要不要改，不回答也行。',
    kind: 'done',
    draw: work,
  },
  { id: '6-ask', step: 6, name: '回答要不要改', note: '现有的答题面板，没有新做界面。', kind: 'ask', draw: work },
  {
    id: '6-failed',
    step: 6,
    name: '没跑起来',
    note: '原因和两条出路都在这一条里。这一步保持没做完。',
    kind: 'failed',
    draw: work,
  },
  {
    id: '0-deck',
    step: 0,
    name: '点了「以后再说」',
    note: '首页上一张卡片，一句话说差哪两步。没有弹窗，也没有红点。',
    kind: 'left',
    draw: deck,
  },
  {
    id: '0-menu',
    step: 0,
    name: '菜单里的入口',
    note: '卡片能关，菜单这一行一直在，直到六步做完。',
    kind: 'menu',
    draw: deck,
  },
  {
    id: '0-done',
    step: 0,
    name: '做完以后的首页',
    note: '向导从菜单里消失。没回答的那个问题留在「等你处理」里。',
    kind: 'done',
    draw: deck,
  },
];
const GROUPS = [
  ['第 1 步 · 系统授权', 1],
  ['第 2 步 · Agent', 2],
  ['第 3 步 · 默认配置', 3],
  ['第 4 步 · 手机', 4],
  ['第 5 步 · 第一个 Project', 5],
  ['第 6 步 · 跑第一个 Coordinator', 6],
  ['向导外面 · 首页', 0],
];

// ── 看稿的工具条 ──────────────────────────────────────
const $ = (q, root = document) => root.querySelector(q);
const view = { id: '1-none', phone: false, dark: false, bare: false, live: {} };
let timer;
function readHash() {
  const parts = decodeURIComponent(location.hash.slice(1)).split(',');
  if (FRAMES.some((f) => f.id === parts[0])) view.id = parts[0];
  for (const key of ['phone', 'dark', 'bare']) view[key] = parts.includes(key);
}
function writeHash() {
  const flags = ['phone', 'dark', 'bare'].filter((key) => view[key]);
  try {
    history.replaceState(null, '', '#' + [view.id, ...flags].join(','));
  } catch {
    // 沙箱里的页面可能不让改地址，不影响看稿。
  }
}
function draw(keepScroll) {
  const frame = FRAMES.find((f) => f.id === view.id);
  const top = keepScroll ? ($('[data-scroll]')?.scrollTop ?? 0) : 0;
  document.documentElement.dataset.theme = view.dark ? 'dark' : 'light';
  document.body.className = [view.phone ? 'is-phone' : '', view.bare ? 'is-bare' : ''].join(' ');
  $('#stage').innerHTML = frame.draw(frame, frame.draw === permissions ? view.live : view.phone);
  if (view.phone) $('#stage .crd').classList.add('mobile');
  const scroll = $('[data-scroll]');
  if (scroll) scroll.scrollTop = top;
  $('#frame').value = view.id;
  $('#note').textContent = frame.note;
  $('#phone').setAttribute('aria-pressed', view.phone);
  $('#dark').setAttribute('aria-pressed', view.dark);
  writeHash();
}
function show(id) {
  clearTimeout(timer);
  view.id = id;
  view.live = {};
  draw();
}
function step(by) {
  const at = FRAMES.findIndex((f) => f.id === view.id);
  show(FRAMES[(at + by + FRAMES.length) % FRAMES.length].id);
}
/** 「去打开」：等三秒多，当作用户在 Mac 上打开了。 */
function open(key) {
  clearTimeout(timer);
  for (const [k, v] of Object.entries(view.live)) if (v === 'wait') view.live[k] = 'off';
  view.live = { ...view.live, [key]: 'wait' };
  draw(true);
  timer = setTimeout(() => {
    view.live = { ...view.live, [key]: PERMS[key].blind ? 'asked' : 'on' };
    draw(true);
  }, 3600);
}
$('#frame').innerHTML = GROUPS.map(
  ([name, n]) =>
    `<optgroup label="${name}">${FRAMES.filter((f) => f.step === n)
      .map((f) => `<option value="${f.id}">${f.id}　${f.name}</option>`)
      .join('')}</optgroup>`,
).join('');
$('#frame').onchange = (e) => show(e.target.value);
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#phone').onclick = () => ((view.phone = !view.phone), draw());
$('#dark').onclick = () => ((view.dark = !view.dark), draw(true));
document.addEventListener('keydown', (e) => {
  if (e.target.matches('textarea, input, select')) return;
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
});
$('#stage').addEventListener('click', (e) => {
  const at = e.target.closest('[data-open], [data-copy], [data-yaml], [data-go]');
  if (!at) return;
  if (at.dataset.open) open(at.dataset.open);
  else if ('copy' in at.dataset) at.textContent = '已复制';
  else if ('yaml' in at.dataset) {
    const yaml = $('.sg-yaml', at.closest('.sg-file'));
    if (yaml) at.textContent = (yaml.hidden = !yaml.hidden) ? '看看内容' : '收起';
  } else show(at.dataset.go);
});
addEventListener('hashchange', () => (readHash(), draw()));
readHash();
draw();
