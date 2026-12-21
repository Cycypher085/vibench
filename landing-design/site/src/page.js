/* ═════════ 这一页 ═════════ */
K.start();
/** 访客的回答：q1、q2、q3。没答的按建议算。 */
const A = {};
const $ = (id) => document.getElementById(id);
const narrow = matchMedia('(max-width: 900px)').matches;
const stop = (name) => K.$(`[data-stop="${name}"]`);

/* 首屏「各家 Agent」：点按展开脚注，悬停只改变光标。 */
const agents = $('agents');
const agentsNote = $('agents-note');
function showAgents(open) {
  if (agents.getAttribute('aria-expanded') === String(open)) return;
  agents.setAttribute('aria-expanded', open);
  agentsNote.setAttribute('aria-hidden', !open);
  if (open) agents.setAttribute('aria-describedby', agentsNote.id);
  else agents.removeAttribute('aria-describedby');
}
agents.onclick = () => showAgents(agents.getAttribute('aria-expanded') !== 'true');
document.addEventListener('click', (e) => {
  if (!agents.contains(e.target) && !agentsNote.contains(e.target)) showAgents(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showAgents(false);
});

/* 首屏「开始使用」：把页尾的安装前提和三步原样复制一份，在按钮下面展开；再点收起。不滚动页面 */
for (const el of K.$$('#install .say, #install .steps')) {
  const copy = el.cloneNode(true);
  // 校对页的编号只标在页尾那一份上
  for (const e of [copy, ...K.$$('[data-k]', copy)]) e.removeAttribute('data-k');
  $('begin-steps').append(copy);
}
$('begin').onclick = () => {
  const open = $('begin-steps').hidden;
  $('begin-steps').hidden = !open;
  $('begin').setAttribute('aria-expanded', open);
};

/* 09:12 开工，09:13 分工 */
$('say').value = STORY.say;
$('say').insertAdjacentHTML('afterend', K.startTools(STORY.project));
const go = K.$('.start-win [data-go]');
go.classList.add('lit');
const work = new K.Work($('work'), { cols: narrow ? 'c' : 'cr', label: '演示：Coordinator 把活分给 Worker' });
work.render(K.at(0));
let run = 0;
async function play() {
  const me = ++run;
  for (const [n, ms] of [
    [1, 0],
    [2, 1300],
    [3, 2200],
    [4, 2600],
  ]) {
    await K.wait(ms);
    if (me !== run) return;
    work.render(K.at(n));
  }
}
K.inView($('work'), () => run || play(), 0.4);
go.onclick = () => {
  go.classList.remove('lit');
  stop('split').scrollIntoView({ block: 'start' });
  play();
};
$('say').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  go.click();
});

K.viewer($('work'));
K.tips();

/* 11:38 拍板：旁边的设计稿跟着选项变 */
const FILES = { big: ['A2', STORY.qs[0].opts[0].label], rows: ['A3', STORY.qs[0].opts[1].label] };
const preview = K.site($('preview'), { design: 'big', syn: true });
const show = (v) => {
  preview.set({ design: v });
  $('pv-name').textContent = `${FILES[v][0]} · ${STORY.tasks[3]} · ${FILES[v][1]}`;
};
function ask() {
  K.answer($('answer'), {
    qs: STORY.qs,
    from: 'search-page',
    files: Object.entries(FILES).map(([v, [id, name]]) => [`${id}-1`, name, v]),
    onPick: (n, v) => (n === 1 ? show(v) : preview.set({ syn: v === 'yes' })),
    onSubmit: (p) => {
      Object.assign(A, { q1: p[1], q2: p[2] });
      const t = K.at(5, A).turns.at(-1);
      $('answer').innerHTML =
        `<div class="apn in sent"><div class="th">${t.batch.join('')}<div class="th-acts">${t.acts.map((x) => `<div>${x}</div>`).join('')}</div>${t.tail.join('')}</div><button type="button" class="qp-btn">${T('ask.again')}</button></div>`;
      K.$('.qp-btn', $('answer')).onclick = ask;
      stop('ask').classList.add('answered');
      settle();
      light();
    },
  });
}

/* 后面几段按访客的回答写 */
const mac = new K.Work($('mac'), {
  cols: 'r',
  widths: { r: 'minmax(0, 1fr)' },
  dark: true,
  label: '演示：同一时刻 Mac 上的 Workers 栏',
});
const kept = new K.Work($('kept'), {
  cols: 'l',
  widths: { l: 'minmax(0, 1fr)' },
  dark: true,
  label: '演示：单独记着的进展和决定',
});
const day = K.day($('day'), () => A);
$('log-report').textContent = `A4-1 ${T('demo.report')}`;
const ways = K.ways($('ways'), () => A);
const recap = K.recapPage($('recap'), { answers: () => A, onSource: goSource });
let asked;
function settle() {
  const q1 = A.q1 ?? 'big';
  $('log-page').firstChild.textContent = T('night.1x', { q1: K.ans[q1] });
  // 选的没变就不重画，访客在这里说过的话还在
  const answered = `${q1} ${A.q2 ?? 'yes'}`;
  if (asked !== answered) ways.reset();
  asked = answered;
  mac.render(K.at(A.q3 ? 7 : 6, A));
  kept.render(K.at(8, A));
  recap.draw();
  day.draw();
}
show('big');
ask();
settle();
$('mention').setAttribute('aria-label', '演示：在 Coordinator 的对话里用 @ 直接发给 search-page');
$('session').setAttribute('aria-label', '演示：打开 search-page 的会话直接说');

/* 18:52 手机上答，Mac 上的 Worker 跟着动 */
K.phone($('phone'), {
  onAnswer: (p) => {
    A.q3 = p[3];
    stop('phone').classList.add('answered');
    settle();
  },
});
$('phone').setAttribute('aria-label', '演示：手机锁屏上的通知');

/* 08:30 Recap：自己按，或者看到一会儿自己演一遍 */
$('recap').setAttribute('aria-label', '演示：Recap');
K.inView(K.$('.recap-hint'), () => setTimeout(recap.play, 900), 0.9);
$('replay').onclick = () => {
  cameFrom = null;
  back();
  recap.play(true);
};

/* 08:41 时间线：滚到了从头扫一遍 */
day.hide();
K.inView($('day'), day.play, 0.5);

/* 点了 Recap 里的出处：回到夜里那一行，或者单独记着的那一栏，描一圈边；底下浮一个按钮带人回来 */
let cameFrom = null,
  recapSeen = false;
function sourceAt(id) {
  if (id === 'A4-1') return $('log-report');
  if (/^\d/.test(id)) return K.$$('.log li').find((li) => K.$('time', li).textContent === id);
  return K.$$('#kept .row').find((el) => K.$('.id', el)?.textContent === id);
}
/** 只滚整页：scrollIntoView 会把装着它的那一栏也滚动。 */
const toMiddle = (el) => {
  const { top, height } = el.getBoundingClientRect();
  scrollTo({ top: scrollY + top - Math.max(80, (innerHeight - height) / 2) });
};
function goSource(id, from) {
  const el = sourceAt(id);
  cameFrom = from;
  el.tabIndex = -1;
  el.dataset.lit = '';
  el.addEventListener('blur', () => delete el.dataset.lit, { once: true });
  el.focus({ preventScroll: true });
  toMiddle(el);
  back();
}
const back = () => ($('back').hidden = !cameFrom || recapSeen);
$('back').onclick = () => {
  const from = cameFrom;
  toMiddle(from.isConnected ? from : $('recap'));
  if (from.isConnected) from.focus({ preventScroll: true });
};
new IntersectionObserver(
  ([e]) => {
    recapSeen = e.isIntersecting;
    if (recapSeen) cameFrom = null;
    back();
  },
  { rootMargin: '-90px 0px' },
).observe($('recap'));

K.deck($('deck'), { cols: narrow ? 'c' : 'lc' });
$('deck').setAttribute('aria-label', '演示：Deck');

/* ── 轨道 ── 一条线从 09:12 的灯走到底，滚到哪亮到哪。 */
const line = K.$('.line'),
  stops = K.$$('[data-stop]');
const base = K.$('.rails .base'), lit = K.$('.rails .lit'), head = K.$('.rails .head'), shade = $('rail-base');
let geo = null;
function measure() {
  const box = line.getBoundingClientRect();
  const mid = (el) => {
    const r = K.$('.lamp', el).getBoundingClientRect();
    return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
  };
  const [x, y0] = mid(stop('start'));
  geo = { x, y0, y1: line.offsetHeight, yOf: Object.fromEntries(stops.map((s) => [s.dataset.stop, mid(s)[1]])) };
  base.setAttribute('d', `M${x} ${y0}V${geo.y1}`);
  // 天黑、天亮两段的灰线在底色够亮处调深，底色一暗就换回原来的灰。data-shade 是占这段高度的四个位置：灰、深、深、灰
  shade.setAttribute('y1', y0);
  shade.setAttribute('y2', geo.y1);
  shade.innerHTML = [['', y0], ...K.$$('.sky', line).flatMap((sky) => {
    const r = sky.getBoundingClientRect();
    return sky.dataset.shade.split(' ').map((at, i) => [i === 1 || i === 2 ? 'deep' : '', r.top - box.top + r.height * at]);
  }), ['', geo.y1]]
    .map(([name, y]) => `<stop class="${name}" offset="${(y - y0) / (geo.y1 - y0)}"/>`)
    .join('');
}
/** 17:40 那幅画：往下滚，太阳落下去，屏幕上的钟从 17:40 走到 18:52，几条线跟着往前长。 */
const dusk = $('dusk');
const tracks = K.$$('[data-track]', dusk).map((g) => {
  const [from, to] = g.dataset.track.split(' ').map(Number);
  return { g, from, to, y: /M\d+ (\d+)/.exec(K.$('.base', g).getAttribute('d'))[1] };
});
function leave() {
  const r = dusk.getBoundingClientRect();
  const p = Math.min(1, Math.max(0, (innerHeight * 0.72 - r.top) / (r.height + innerHeight * 0.12)));
  const m = 17 * 60 + 40 + Math.round(p * 72);
  K.$('.clock', dusk).textContent = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  K.$('.sun', dusk).style.transform = `translateY(${p * 150}px)`;
  K.$('.sun', dusk).style.opacity = Math.max(0, 1 - p * 1.5);
  for (const { g, from, to, y } of tracks) {
    const x = from + (to - from) * p;
    K.$('.run', g).setAttribute('d', `M242 ${y}H${x}`);
    K.$('.head', g).setAttribute('transform', `translate(${x} ${y})`);
    K.$$('.mark', g).forEach((c) => (c.setAttribute('cy', y), (c.style.opacity = +(+c.getAttribute('cx') < x - 5))));
  }
}

/** 天黑那一段，顶栏也跟着暗下来。 */
const bar = K.$('.bar'), night = K.$('.stretch.night');
function dim() {
  const r = night.getBoundingClientRect();
  bar.classList.toggle('night', r.top < 170 && r.bottom > -80);
}
function light() {
  if (!geo) return;
  dim();
  leave();
  const { x, y0, y1, yOf } = geo;
  const h = Math.min(y1, Math.max(y0, innerHeight * 0.55 - line.getBoundingClientRect().top));
  lit.setAttribute('d', `M${x} ${y0}V${h}`);
  head.setAttribute('transform', `translate(${x} ${h})`);
  head.style.display = h < y1 - 12 ? '' : 'none';
  for (const s of stops) s.classList.toggle('on', yOf[s.dataset.stop] < h + 10);
}
addEventListener('scroll', light, { passive: true });
new ResizeObserver(() => {
  measure();
  light();
}).observe(line);
