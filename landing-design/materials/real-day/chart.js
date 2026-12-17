// 把一天的记录画成时间线。只认 README.md 里写的数据格式，不认是哪一天、谁的数据。
// drawDay(svg, data, { from, to, rowHeight, left, onPick })，宽度取 svg 外层的宽度，窗口变了再调一次。
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

window.drawDay = (svg, data, { from = 0, to = data.asOf, rowHeight = 18, left = 176, onPick = () => {} } = {}) => {
  const width = svg.parentElement.clientWidth;
  const top = 30,
    bar = Math.round(rowHeight * 0.55),
    gap = 14;
  const x = (m) => left + ((Math.min(to, Math.max(from, m)) - from) / (to - from)) * (width - left - 6);
  const seen = (a, b = a) => b >= from && a <= to;
  const rowsEnd = top + rowHeight * (data.workers.length + 2);
  const height = rowsEnd + gap + 26;
  const y = (row) => top + rowHeight * row;
  const name = (row, text, hold) =>
    `<text class="name${hold ? ' hold' : ''}" x="0" y="${y(row) + bar}">${esc(text)}</text>`;
  const rect = (row, [a, b], cls, pick) =>
    seen(a, b)
      ? `<rect class="${cls}" data-pick="${pick}" x="${x(a)}" y="${y(row)}" width="${Math.max(2, x(b) - x(a))}" height="${bar}" rx="2"/>`
      : '';

  const hours = Array.from({ length: 25 }, (_, h) => h * 60).filter((m) => seen(m));
  const every = Math.max(1, Math.ceil(hours.length / Math.max(2, (width - left) / 62)));
  const axis = hours
    .filter((_, i) => i % every === 0)
    .map(
      (m) =>
        `<text class="tick" x="${x(m)}" y="13" text-anchor="middle">${clock(m)}</text><path class="grid" d="M${x(m)} ${top - 9}V${height}"/>`,
    );

  // 每一行能点的东西都登记在 picks 里，onPick 拿到原始记录
  const picks = [];
  const pick = (item) => picks.push(item) - 1;
  const you = data.you
    .filter((e) => seen(e.at))
    .map(
      (e) =>
        `<circle class="you ${e.kind}" data-pick="${pick({ type: 'you', ...e })}" cx="${x(e.at)}" cy="${y(0) + bar / 2}" r="3.6"/>`,
    );
  const coordinator = data.coordinator.map((s) => rect(1, s, 'work', pick({ type: 'coordinator', span: s })));
  const workers = data.workers.map((w, i) => {
    const bars = w.spans.map((s) =>
      rect(i + 2, s, w.hold ? 'work held' : 'work', pick({ type: 'worker', ...w, span: s })),
    );
    return name(i + 2, w.name ?? '名字待定', w.hold) + bars.join('');
  });
  const base = rowsEnd + gap;
  const commits = data.commits
    .filter((c) => seen(c.at))
    .map((c) => {
      const px = x(c.at);
      return `<g data-pick="${pick({ type: 'commit', ...c })}"><path class="commit${c.hold ? ' held' : ''}${c.merge ? ' merge' : ''}" d="M${px} ${base - (c.hold ? 0 : 5)}V${base + 14}"/><rect class="hit" x="${px - 3}" y="${base - 7}" width="6" height="23"/></g>`;
    });

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('height', height);
  svg.innerHTML = `${axis.join('')}${name(0, '你')}<path class="base" d="M${left} ${y(0) + bar / 2}H${width - 6}"/>${you.join('')}${name(1, 'Coordinator')}${coordinator.join('')}${workers.join('')}<text class="name" x="0" y="${base + 11}">git 提交</text>${commits.join('')}`;
  const say = (e) => {
    const hit = e.target.closest('[data-pick]');
    if (hit) onPick(picks[hit.dataset.pick], clock);
  };
  svg.onpointerover = say;
  svg.onclick = say;
};
