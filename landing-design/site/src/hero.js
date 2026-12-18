/* ═════════ 首屏：航母带着一队舰 ═════════
   航母是 Coordinator，周围的护卫舰是各家 Agent。舰上的灯照产品的意思：蓝在干活，黄在等你拿主意，绿做完了。
   航母桅顶拉到各舰的蓝线是它在派活，线上跑的光点是派下去的事；做完的舰往回送绿点，等你的舰一圈圈闪黄。
   自己写的一点 3D：船由几块平面拼成，按光照着色、墨线描边，按远近先后画（画家算法）。
   航母离镜头最近，船头画出屏幕的下沿；页面往下滚，船队再往前冲一点。
   本机预览（127.0.0.1）左下角能切标题候选和画法，用户挑定后删掉另外的（hero.alt.*、SHOTS 里没选中的、pick()）。 */
(() => {
  const host = document.getElementById('fleet');
  if (!host) return;
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── 向量 ── */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
  const centroid = (ps) => mul(ps.reduce(add, [0, 0, 0]), 1 / ps.length);
  /** 多边形的法线（Newell），退化成三角形的面也算得出来 */
  const normal = (ps) => {
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i],
        b = ps[(i + 1) % ps.length];
      x += (a[1] - b[1]) * (a[2] + b[2]);
      y += (a[2] - b[2]) * (a[0] + b[0]);
      z += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  /** 绕 y 转 yaw，再前后俯仰 pitch、左右横摇 roll */
  const rotor = (yaw, pitch = 0, roll = 0) => {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch),
      cr = Math.cos(roll),
      sr = Math.sin(roll);
    return ([x, y, z]) => {
      [x, y] = [x * cr - y * sr, x * sr + y * cr];
      [y, z] = [y * cp - z * sp, y * sp + z * cp];
      return [x * cy + z * sy, y, -x * sy + z * cy];
    };
  };
  let seed = 7;
  const rand = (a, b) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * (b - a) + a;

  /* ── 颜色：信号楼的搪瓷灰绿，按光照调亮暗，远处往海雾靠 ── */
  const MAT = {
    hull: [0.68, 0.016, 212],
    deck: [0.43, 0.014, 232],
    edge: [0.52, 0.015, 225],
    deck2: [0.6, 0.012, 215],
    sup: [0.86, 0.01, 190],
    dark: [0.36, 0.02, 235],
    plane: [0.9, 0.006, 205],
  };
  const HAZE = [0.9, 0.02, 205];
  const LIGHT = unit([-0.55, 0.8, 0.5]);
  const LAMP = { work: 'oklch(0.62 0.15 250)', ask: 'oklch(0.78 0.16 65)', done: 'oklch(0.63 0.16 150)' };
  const tone = (m, n, fog) => {
    const k = dot(n, LIGHT);
    const l = mix(m[0] + k * 0.15 - 0.03, HAZE[0], fog);
    return `oklch(${clamp(l, 0, 1).toFixed(3)} ${mix(m[1], HAZE[1], fog).toFixed(3)} ${mix(m[2], HAZE[2], fog).toFixed(0)})`;
  };
  const ink = (a) => `oklch(0.23 0.022 215 / ${a.toFixed(3)})`;

  /* ── 船的部件。船自己的坐标：船头朝 +z，右舷在 -x，水线 y = 0 ── */
  const mesh = () => ({ faces: [], lines: [], groups: [], lamp: null });
  /** 一个面。hint 指向外面，用来定法线朝向；layer 定先后：0 船身 1 甲板边 2 甲板 3 甲板上的标线和飞机 4 上层建筑 */
  const face = (m, ps, mat, layer, hint, g = -1) => {
    let n = normal(ps);
    if (dot(n, hint) < 0) {
      ps = [...ps].reverse();
      n = mul(n, -1);
    }
    m.faces.push({ ps, n, mat, layer, g });
  };
  /** 船身：从船尾到船头取 13 个横截面，甲板边和水线各一圈；返回某处甲板的高度 */
  const hull = (m, { L, B, W, D, sheer = 0, rake = 0.06, deck = 'deck2' }) => {
    const N = 12,
      port = [],
      star = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N,
        bow = clamp((t - 0.5) / 0.5, 0, 1);
      const aft = t < 0.12 ? t / 0.12 : 1;
      const f = (0.86 + aft * 0.14) * Math.cos((bow * Math.PI) / 2) ** 0.75;
      const fw = (0.8 + aft * 0.2) * Math.cos((Math.min(1, bow * 1.08) * Math.PI) / 2) ** 1.1;
      const z = (t - 0.5) * L,
        zw = z - rake * L * bow ** 1.6,
        h = D + sheer * bow * bow;
      port.push([
        [W * fw, 0, zw],
        [B * f, h, z],
      ]);
      star.push([
        [-W * fw, 0, zw],
        [-B * f, h, z],
      ]);
    }
    for (const [s, R] of [
      [1, port],
      [-1, star],
    ])
      for (let i = 0; i < N; i++) face(m, [R[i][0], R[i + 1][0], R[i + 1][1], R[i][1]], 'hull', 0, [s, 0, 0]);
    face(m, [star[0][0], port[0][0], port[0][1], star[0][1]], 'hull', 0, [0, 0, -1]);
    if (deck) face(m, [...port.map((p) => p[1]), ...star.map((p) => p[1]).reverse()], deck, 2, [0, 1, 0]);
    m.water = [...port.map((p) => p[0]), ...star.map((p) => p[0]).reverse()];
    m.L = L;
    m.B = B;
    m.W = W;
    m.stem = L / 2 - rake * L;
    return (z) => D + sheer * clamp((z / L + 0.5 - 0.5) / 0.5, 0, 1) ** 2;
  };
  /** 一个盒子，上面可以收窄（top、topZ）、往后错（back） */
  const box = (m, { x = 0, y = 0, z = 0, w, h, d, top = 1, topZ = top, back = 0, mat = 'sup' }) => {
    const c = [x, y + h / 2, z];
    const g = m.groups.push(c) - 1;
    const hw = w / 2,
      hd = d / 2,
      tw = hw * top,
      td = hd * topZ;
    const b = [
      [x - hw, y, z - hd],
      [x + hw, y, z - hd],
      [x + hw, y, z + hd],
      [x - hw, y, z + hd],
    ];
    const t = [
      [x - tw, y + h, z - td + back],
      [x + tw, y + h, z - td + back],
      [x + tw, y + h, z + td + back],
      [x - tw, y + h, z + td + back],
    ];
    face(m, t, mat, 4, [0, 1, 0], g);
    for (let i = 0; i < 4; i++) {
      const q = [b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]];
      face(m, q, mat, 4, sub(centroid(q), c), g);
    }
  };
  const line = (m, a, b, w, layer = 4) => m.lines.push({ a, b, w, layer, g: m.groups.push(mul(add(a, b), 0.5)) - 1 });
  /** 平面图（x、z）拉成一块板：航母的飞行甲板 */
  const slab = (m, plan, y0, y1) => {
    m.plan = plan.map(([x, z]) => [x, y1, z]);
    let area = 0;
    plan.forEach(([x, z], i) => {
      const [x2, z2] = plan[(i + 1) % plan.length];
      area += x * z2 - x2 * z;
    });
    const s = Math.sign(area);
    plan.forEach(([x, z], i) => {
      const [x2, z2] = plan[(i + 1) % plan.length];
      face(
        m,
        [
          [x, y0, z],
          [x2, y0, z2],
          [x2, y1, z2],
          [x, y1, z],
        ],
        'edge',
        1,
        [s * (z2 - z), 0, -s * (x2 - x)],
      );
    });
    face(
      m,
      plan.map(([x, z]) => [x, y1, z]),
      'deck',
      2,
      [0, 1, 0],
    );
  };
  /** 甲板上停的飞机：一个小三角翼 */
  const PLANE = [
    [0, 0.9],
    [0.2, 0.2],
    [0.62, -0.32],
    [0.24, -0.34],
    [0.3, -0.62],
    [0, -0.5],
    [-0.3, -0.62],
    [-0.24, -0.34],
    [-0.62, -0.32],
    [-0.2, 0.2],
  ];
  const plane = (m, x, y, z, yaw, s) => {
    const c = Math.cos(yaw),
      si = Math.sin(yaw);
    face(
      m,
      PLANE.map(([px, pz]) => [x + (px * c + pz * si) * s, y, z + (-px * si + pz * c) * s]),
      'plane',
      3,
      [0, 1, 0],
    );
  };

  const carrier = () => {
    const m = mesh();
    hull(m, { L: 31, B: 2.9, W: 2.3, D: 1.9, sheer: 0.2, rake: 0.09, deck: null });
    const y0 = 1.85,
      y1 = 2.2;
    // 左舷伸出去的是斜角甲板，右舷是舰岛
    slab(
      m,
      [
        [-3.1, -16],
        [3.0, -16],
        [3.5, -12],
        [4.6, -6.5],
        [5.0, -1],
        [4.5, 3.5],
        [3.4, 7.5],
        [2.8, 12.5],
        [1.9, 16.3],
        [-1.1, 16.6],
        [-2.6, 13.4],
        [-3.4, 8],
        [-3.7, 0],
        [-3.7, -9],
        [-3.4, -14],
      ],
      y0,
      y1,
    );
    const top = y1 + 0.015;
    m.marks = [
      // 斜角甲板的中线和两条边线、船头两条弹射轨道、右舷一条边线
      { a: [-0.6, top, -15.2], b: [3.7, top, 3.2], dash: true },
      { a: [-1.8, top, -15.4], b: [2.5, top, 3.8] },
      { a: [0.6, top, -15], b: [4.6, top, 1.6] },
      { a: [-0.9, top, 7], b: [-0.4, top, 16.2] },
      { a: [0.9, top, 6.5], b: [1.3, top, 16] },
      { a: [-3.2, top, -13], b: [-3.2, top, 9], soft: true },
    ];
    for (const [x, z, yaw] of [
      [-2.7, 6.5, 2.4],
      [-2.6, 8.3, 2.4],
      [-2.4, 10.1, 2.4],
      [-2.1, 11.9, 2.4],
      [-2.7, -6.5, 2.2],
      [-2.6, -8.5, 2.2],
      [-2.5, -10.5, 2.2],
      [2.9, -13.6, -0.6],
      [1.6, -14.2, -0.3],
      [3.9, -3.5, 1.2],
    ])
      plane(m, x, top + 0.01, z, yaw, 0.95);
    // 舰岛
    box(m, { x: -3.05, y: y1, z: -2.6, w: 1.05, h: 1.45, d: 3.8, top: 0.96 });
    box(m, { x: -3.05, y: y1 + 1.45, z: -2.2, w: 0.95, h: 0.7, d: 2.6, top: 0.94, topZ: 0.9 });
    box(m, { x: -3.05, y: y1 + 2.15, z: -1.9, w: 0.85, h: 0.38, d: 1.5, mat: 'dark' });
    const mast = [-3.05, y1 + 2.53, -1.9];
    line(m, mast, add(mast, [0, 1.9, 0]), 0.1);
    line(m, add(mast, [-0.55, 1.2, 0]), add(mast, [0.55, 1.2, 0]), 0.07);
    m.lamp = { p: add(mast, [0, 2.1, 0]), r: 0.32 };
    return m;
  };

  const escort = (s) => {
    const m = mesh();
    const L = 15 * s,
      D = 0.85 * s;
    const deckAt = hull(m, { L, B: 1.08 * s, W: 0.86 * s, D, sheer: 0.45 * s, rake: 0.05 });
    box(m, { z: 4.4 * s, y: deckAt(4.4 * s) - 0.02, w: 0.5 * s, h: 0.26 * s, d: 0.7 * s, top: 0.7 });
    line(m, [0, deckAt(4.4 * s) + 0.15 * s, 4.7 * s], [0, deckAt(4.4 * s) + 0.2 * s, 5.9 * s], 0.07 * s);
    box(m, { z: 1.7 * s, y: D, w: 1.55 * s, h: 0.85 * s, d: 3.3 * s, top: 0.94, topZ: 0.86 });
    box(m, { z: 2.1 * s, y: D + 0.85 * s, w: 1.25 * s, h: 0.48 * s, d: 1.5 * s, top: 0.92, topZ: 0.78 });
    box(m, { z: 2.55 * s, y: D + 1.05 * s, w: 1.0 * s, h: 0.2 * s, d: 0.45 * s, mat: 'dark' });
    box(m, {
      z: -1.3 * s,
      y: D,
      w: 0.95 * s,
      h: 1.35 * s,
      d: 1.35 * s,
      top: 0.75,
      topZ: 0.7,
      back: -0.15 * s,
      mat: 'dark',
    });
    box(m, { z: -3.6 * s, y: D, w: 1.4 * s, h: 0.72 * s, d: 2.6 * s, top: 0.95 });
    const mast = [0, D + 1.33 * s, 1.5 * s];
    line(m, mast, add(mast, [0, 1.75 * s, -0.15 * s]), 0.08 * s);
    line(m, add(mast, [-0.5 * s, 1.0 * s, -0.08 * s]), add(mast, [0.5 * s, 1.0 * s, -0.08 * s]), 0.06 * s);
    m.lamp = { p: add(mast, [0, 1.95 * s, -0.17 * s]), r: 0.26 * s };
    return m;
  };

  /* ── 编队：x 横向，z 沿航向。agent 和 state 决定名牌和灯 ── */
  const FLEET = [
    { x: 0, z: 0, carrier: true },
    { x: -14, z: -14, s: 1, agent: 'claude', state: 'work', tag: 1 },
    { x: 15, z: -22, s: 1, agent: 'codex', state: 'ask', tag: 1 },
    { x: -31, z: -38, s: 1.05, state: 'done' },
    { x: 31, z: -46, s: 1, agent: 'agy', state: 'work', tag: 2 },
    { x: -6, z: -60, s: 0.95, state: 'work' },
    { x: 14, z: -84, s: 1, state: 'done' },
    { x: -48, z: -80, s: 1, state: 'work' },
    { x: 50, z: -96, s: 1, state: 'work' },
    { x: -24, z: -118, s: 0.9, state: 'ask' },
    { x: 28, z: -138, s: 0.9, state: 'work' },
    { x: -66, z: -136, s: 0.9, state: 'work' },
    { x: 70, z: -158, s: 0.9, state: 'done' },
  ];
  const NAMES = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity' };
  const ships = FLEET.map((o, i) => ({
    ...o,
    m: o.carrier ? carrier() : escort(o.s),
    ph: rand(0, 6.28),
    yaw: o.carrier ? 0 : rand(-0.025, 0.025),
    delay: o.carrier ? 0 : 0.05 + i * 0.035,
    beat: rand(0, 1),
  }));
  const STREAKS = Array.from({ length: 240 }, () => ({
    x: rand(-110, 110),
    z: rand(-190, 50),
    len: rand(0.5, 2.4),
    ph: rand(0, 6.28),
  }));

  /* ── 镜头。三种画法：eye 在哪、看着哪（look 落在画面的 ax、ay 处）、焦距是宽度的几倍 ── */
  const SHOTS = {
    a: {
      name: '迎面',
      heading: 0,
      wide: { eye: [5, 5.2, 30], look: [-1, 1.5, -14], ax: 0.56, ay: 0.6, F: 0.95 },
      narrow: { eye: [5, 5.2, 30], look: [-1, 1.5, -14], ax: 0.6, ay: 0.7, F: 1.6 },
    },
    b: {
      name: '仰视',
      heading: -0.1,
      wide: { eye: [4.5, 2.6, 26], look: [-1, 3.4, -10], ax: 0.55, ay: 0.6, F: 0.86 },
      narrow: { eye: [4.5, 2.6, 26], look: [-1, 3.4, -10], ax: 0.56, ay: 0.72, F: 1.55 },
    },
    c: {
      name: '俯瞰',
      heading: 0,
      wide: { eye: [3, 16, 40], look: [0, 0, -18], ax: 0.56, ay: 0.62, F: 0.8 },
      narrow: { eye: [3, 16, 40], look: [0, 0, -18], ax: 0.52, ay: 0.62, F: 1.25 },
    },
  };
  let shot = SHOTS.a;

  /* ── 尺寸：canvas 比 .fleet 往上伸 up、往下伸 out ── */
  const V = { w: 0, h: 0, up: 0, out: 0, dpr: 1, r: 17 };
  let cam = null;
  const layout = () => {
    const css = getComputedStyle(host);
    V.up = parseFloat(css.getPropertyValue('--up')) || 0;
    V.out = parseFloat(css.getPropertyValue('--out')) || 0;
    V.w = host.clientWidth;
    V.h = host.clientHeight;
    V.dpr = Math.min(2, devicePixelRatio || 1);
    V.r = parseFloat(getComputedStyle(host.parentElement).borderTopLeftRadius) - 1;
    canvas.width = Math.round(V.w * V.dpr);
    canvas.height = Math.round((V.h + V.up + V.out) * V.dpr);
    const spec = V.w < 700 ? shot.narrow : shot.wide;
    const f = unit(sub(spec.look, spec.eye));
    const r = unit(cross(f, [0, 1, 0]));
    cam = { C: spec.eye, f, r, u: cross(r, f), F: spec.F * V.w, cx: spec.ax * V.w, cy: V.up + spec.ay * V.h };
    const hz = unit([f[0], 0, f[2]]);
    cam.horizon = cam.cy - (cam.F * dot(hz, cam.u)) / dot(hz, f);
  };
  /** 世界坐标 → 画面坐标（CSS 像素）和到镜头的深度 */
  const P = (p) => {
    const d = sub(p, cam.C),
      z = dot(d, cam.f);
    return [cam.cx + (cam.F * dot(d, cam.r)) / z, cam.cy - (cam.F * dot(d, cam.u)) / z, z];
  };
  const path = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };
  /** 屏幕的下半截（圆角）：海只画在这里面，冲出来的船头不受它限制 */
  const screenClip = () => {
    const { w, r } = V,
      b = V.up + V.h;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, b - r);
    ctx.arcTo(w, b, w - r, b, r);
    ctx.lineTo(r, b);
    ctx.arcTo(0, b, 0, b - r, r);
    ctx.closePath();
    ctx.clip();
  };

  /* ── 时间：t 秒。开场船队从远处开进来，到位后派活的线一条条拉出去 ── */
  const ARRIVE = 2.6;
  let t0 = performance.now(),
    t = 0,
    push = 0;
  const heading = () => shot.heading;
  /** 一条船这一帧在哪、什么姿态 */
  const place = (s) => {
    const fwd = [Math.sin(heading()), 0, Math.cos(heading())];
    const side = [Math.cos(heading()), 0, -Math.sin(heading())];
    const k = ease((t - s.delay) / ARRIVE);
    const along = s.z - (1 - k) * 60 + push;
    const bob = still ? 0 : t;
    s.rot = rotor(heading() + s.yaw, Math.sin(bob * 0.7 + s.ph) * 0.006, Math.sin(bob * 0.55 + s.ph * 1.3) * 0.012);
    s.pos = add(add(mul(side, s.x), mul(fwd, along)), [0, Math.sin(bob * 0.9 + s.ph) * 0.05, 0]);
    s.fwd = fwd;
    s.at = (v) => add(s.rot(v), s.pos);
    s.depth = P(s.pos)[2];
  };

  const drawWater = () => {
    const top = Math.max(cam.horizon, V.up - 24),
      bottom = V.up + V.h;
    // 天边一层暖白的雾，海从浅到深
    const haze = ctx.createLinearGradient(0, top - 140, 0, top + 2);
    haze.addColorStop(0, 'oklch(0.96 0.03 95 / 0)');
    haze.addColorStop(1, 'oklch(0.95 0.035 95 / 0.95)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, top - 140, V.w, 142);
    const sea = ctx.createLinearGradient(0, top, 0, bottom);
    sea.addColorStop(0, 'oklch(0.86 0.025 205)');
    sea.addColorStop(0.18, 'oklch(0.74 0.04 220)');
    sea.addColorStop(1, 'oklch(0.5 0.06 238)');
    ctx.fillStyle = sea;
    ctx.fillRect(0, top, V.w, bottom - top);
    // 浪花：一道道短横线，相对船队往后流
    const fwd = [Math.sin(heading()), 0, Math.cos(heading())];
    ctx.lineCap = 'round';
    for (const s of STREAKS) {
      const z = ((((s.z - t * 3 - -190) % 240) + 240) % 240) - 190;
      const c = add([s.x, 0, 0], mul(fwd, z));
      const a = P(add(c, [-s.len / 2, 0, 0])),
        b = P(add(c, [s.len / 2, 0, 0]));
      if (a[2] < 4 || b[2] < 4) continue;
      const near = clamp(1 - a[2] / 170, 0, 1);
      ctx.strokeStyle = `oklch(0.98 0.01 200 / ${(0.08 + near * 0.32 + Math.sin(t * 2 + s.ph) * 0.05).toFixed(3)})`;
      ctx.lineWidth = clamp((cam.F * 0.11) / a[2], 0.6, 3);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  };

  /** 船尾拖出去的白浪和两道开叉的浪 */
  const drawWake = (s) => {
    const L = s.m.L,
      B = s.m.B,
      len = L * 2;
    const at = (x, z) => add(s.pos, add(mul([s.fwd[2], 0, -s.fwd[0]], x), mul(s.fwd, z)));
    const p0 = P(at(0, -L / 2)),
      p1 = P(at(0, -L / 2 - len));
    if (p0[2] < 2) return;
    const fade = (a, b, alpha) => {
      const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      g.addColorStop(0, `oklch(0.98 0.01 200 / ${alpha})`);
      g.addColorStop(1, 'oklch(0.98 0.01 200 / 0)');
      return g;
    };
    ctx.fillStyle = fade(p0, p1, 0.45);
    path([at(-B * 0.55, -L / 2), at(B * 0.55, -L / 2), at(B * 1.25, -L / 2 - len), at(-B * 1.25, -L / 2 - len)].map(P));
    ctx.fill();
    for (const side of [1, -1]) {
      ctx.lineWidth = clamp((cam.F * 0.07) / p0[2], 0.5, 2);
      const a = at(side * B * 0.9, L * 0.25),
        b = at(side * (B * 0.9 + len * 0.3), L * 0.25 - len * 0.8);
      const pa = P(a),
        pb = P(b);
      ctx.strokeStyle = fade(pa, pb, 0.4);
      ctx.beginPath();
      ctx.moveTo(pa[0], pa[1]);
      ctx.lineTo(pb[0], pb[1]);
      ctx.stroke();
    }
  };
  /** 船头推开的浪和贴着水线的一圈白 */
  const drawFoam = (s) => {
    const L = s.m.L,
      W = s.m.W,
      stem = s.m.stem;
    const at = (x, z) => add(s.pos, add(mul([s.fwd[2], 0, -s.fwd[0]], x), mul(s.fwd, z)));
    ctx.fillStyle = 'oklch(0.985 0.008 200 / 0.75)';
    for (const side of [1, -1]) {
      path(
        [
          at(0, stem + 0.15),
          at(side * W * 1.05, stem - L * 0.12),
          at(side * W * 1.35, stem - L * 0.24),
          at(side * W * 0.95, stem - L * 0.17),
        ].map(P),
      );
      ctx.fill();
    }
    const d = s.depth;
    ctx.strokeStyle = 'oklch(0.985 0.008 200 / 0.7)';
    ctx.lineWidth = clamp((cam.F * 0.18) / d, 0.8, 4);
    path(s.m.water.map((v) => P(s.at(mul(v, 1.06)))));
    ctx.stroke();
  };

  const drawShip = (s) => {
    const fog = clamp((s.depth - 50) / 220, 0, 0.72);
    const gd = s.m.groups.map((g) => P(s.at(g))[2]);
    const items = [];
    for (const f of s.m.faces) {
      const ps = f.ps.map(s.at),
        n = s.rot(f.n);
      if (dot(n, sub(cam.C, centroid(ps))) <= 0) continue;
      const q = ps.map(P);
      items.push({
        f,
        n,
        q,
        layer: f.layer,
        gd: f.g >= 0 ? gd[f.g] : 0,
        d: q.reduce((a, p) => a + p[2], 0) / q.length,
      });
    }
    for (const l of s.m.lines) {
      const q = [P(s.at(l.a)), P(s.at(l.b))];
      items.push({ l, q, layer: l.layer, gd: gd[l.g], d: (q[0][2] + q[1][2]) / 2 });
    }
    if (s.m.marks) items.push({ marks: true, layer: 3, gd: 0, d: 1e9 });
    items.sort((a, b) => a.layer - b.layer || b.gd - a.gd || b.d - a.d);
    const lw = clamp((cam.F * 0.045) / s.depth, 0.3, 1.2);
    ctx.lineJoin = 'round';
    for (const it of items) {
      if (it.marks) {
        drawMarks(s, fog);
        continue;
      }
      if (it.l) {
        ctx.strokeStyle = tone(MAT.dark, [0, 1, 0], fog);
        ctx.lineWidth = Math.max(0.6, (cam.F * it.l.w) / it.d);
        ctx.beginPath();
        ctx.moveTo(it.q[0][0], it.q[0][1]);
        ctx.lineTo(it.q[1][0], it.q[1][1]);
        ctx.stroke();
        continue;
      }
      path(it.q);
      ctx.fillStyle = tone(MAT[it.f.mat], it.n, fog);
      ctx.fill();
      ctx.strokeStyle = ink(0.5 * (1 - fog * 1.2));
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };
  const drawMarks = (s, fog) => {
    ctx.strokeStyle = `oklch(0.97 0.01 95 / ${0.85 * (1 - fog)})`;
    for (const k of s.m.marks) {
      const a = P(s.at(k.a)),
        b = P(s.at(k.b));
      ctx.lineWidth = clamp((cam.F * 0.09) / a[2], 0.5, 2.2);
      ctx.globalAlpha = k.soft ? 0.5 : 1;
      ctx.setLineDash(k.dash ? [ctx.lineWidth * 4, ctx.lineWidth * 3] : []);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  };

  /** 冲出屏幕的那一截在页面上投下的影子 */
  const drawShadow = (s) => {
    const b = V.up + V.h,
      off = 4000;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, b, V.w, V.out);
    ctx.clip();
    ctx.shadowColor = 'oklch(0.23 0.022 215 / 0.32)';
    ctx.shadowBlur = 26 * V.dpr;
    ctx.shadowOffsetX = off * V.dpr;
    ctx.shadowOffsetY = 22 * V.dpr;
    ctx.translate(-off, 0);
    ctx.fillStyle = '#000';
    path((s.m.plan || s.m.water).map((v) => P(s.at(v))));
    ctx.fill();
    ctx.restore();
  };

  /* ── 派活的线、灯和光点 ── */
  const arc = (a, b, k) => {
    const mid = add(mul(add(a, b), 0.5), [0, Math.hypot(...sub(a, b)) * 0.07, 0]);
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const u = (i / 18) * k;
      pts.push(P(add(add(mul(a, (1 - u) ** 2), mul(mid, 2 * u * (1 - u))), mul(b, u * u))));
    }
    return pts;
  };
  const glow = (x, y, r, color, a = 1) => {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.shadowColor = color;
    ctx.shadowBlur = r * 3 * V.dpr;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const drawLinks = () => {
    const lead = ships[0],
      from = lead.at(lead.m.lamp.p);
    ships.slice(1).forEach((s, i) => {
      const k = still ? 1 : ease((t - ARRIVE + 0.3 - i * 0.12) / 0.6);
      if (k <= 0) return;
      const to = s.at(s.m.lamp.p),
        pts = arc(from, to, k);
      const far = clamp((P(to)[2] - 40) / 200, 0, 1);
      ctx.strokeStyle = `oklch(0.62 0.15 250 / ${(0.55 - far * 0.35).toFixed(3)})`;
      ctx.lineWidth = 1.5 - far * 0.7;
      ctx.beginPath();
      pts.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
      if (k < 1 || still) return;
      // 光点：派下去是蓝的，做完的往回送绿的
      const u = (t * 0.45 + s.beat) % 1;
      const full = arc(from, to, 1);
      const at = s.state === 'done' ? 18 - Math.round(u * 18) : Math.round(u * 18);
      const p = full[at];
      glow(p[0], p[1], 2.6 - far, s.state === 'done' ? LAMP.done : LAMP.work, 1 - far * 0.5);
    });
  };
  const drawLamps = () => {
    ships.forEach((s, i) => {
      const p = P(s.at(s.m.lamp.p));
      if (p[2] < 2) return;
      const r = Math.max(1.6, (cam.F * s.m.lamp.r) / p[2]);
      const state = i === 0 ? 'work' : s.state;
      const on = still || t > ARRIVE - 0.2 + i * 0.12;
      if (!on) return glow(p[0], p[1], r, 'oklch(0.995 0.002 168)', 0.9);
      const breathe = state === 'work' && !still ? 0.72 + 0.28 * Math.cos(t * 2.85 + s.ph) : 1;
      glow(p[0], p[1], r, LAMP[state], breathe);
      if (state === 'ask' && !still) {
        const u = (t * 0.6 + s.beat) % 1;
        ctx.strokeStyle = `oklch(0.78 0.16 65 / ${(0.8 * (1 - u)).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p[0], p[1], r + u * r * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
  };

  /* ── 名牌：HTML，跟着桅顶的灯走 ── */
  const tags = ships
    .map((s, i) => {
      if (i && !s.tag) return null;
      const el = document.createElement('div');
      el.className = i ? 'ftag' : 'ftag lead-tag';
      el.innerHTML = i ? `${K.logo(s.agent, 12)}<span>${NAMES[s.agent]}</span>` : '<span>Coordinator</span>';
      host.append(el);
      return { el, s };
    })
    .filter(Boolean);
  const placeTags = () => {
    const narrow = V.w < 700,
      taken = [];
    for (const { el, s } of tags) {
      const p = P(s.at(s.m.lamp.p));
      const gap = s.carrier ? 22 : 15,
        w = el.offsetWidth,
        h = el.offsetHeight;
      // 名牌之间、名牌和画面边上留出空，挤不下的先不显示（航母的排在最前面）
      const r = [p[0] - w / 2 - 4, p[1] - V.up - gap - h - 4, w + 8, h + 8];
      const clash = taken.some((o) => r[0] < o[0] + o[2] && o[0] < r[0] + r[2] && r[1] < o[1] + o[3] && o[1] < r[1] + r[3]);
      const show = (!narrow || !s.tag || s.tag === 1) && p[2] > 2 && r[0] > 0 && r[0] + r[2] < V.w && !clash;
      if (show) taken.push(r);
      el.style.visibility = show ? '' : 'hidden';
      el.style.setProperty('--stem', `${gap - 6}px`);
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${(p[1] - V.up).toFixed(1)}px) translate(-50%, calc(-100% - ${gap}px))`;
      el.classList.toggle('on', still || t > ARRIVE + 0.2);
    }
  };

  /* ── 一帧 ── */
  const frame = () => {
    ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    ctx.clearRect(0, 0, V.w, V.h + V.up + V.out);
    ships.forEach(place);
    const lead = ships[0];
    const order = ships.slice(1).sort((a, b) => b.depth - a.depth);
    ctx.save();
    screenClip();
    drawWater();
    ships.forEach(drawWake);
    for (const s of order) {
      drawFoam(s);
      drawShip(s);
    }
    drawFoam(lead);
    ctx.restore();
    drawShadow(lead);
    drawShip(lead);
    drawLinks();
    drawLamps();
    placeTags();
  };

  /* ── 跑起来：只在首屏看得见时画；减少动态时只画到位的一帧 ── */
  let raf = 0,
    seen = true,
    drawn = 0;
  // 动作都慢，每秒画 30 帧就够，省一半电
  const loop = (now) => {
    raf = seen ? requestAnimationFrame(loop) : 0;
    if (now - drawn < 30) return;
    drawn = now;
    t = (now - t0) / 1000;
    push = still ? 0 : clamp(scrollY / 500, 0, 1) * (V.w < 700 ? 1.5 : 2.5);
    frame();
  };
  const restart = () => {
    t0 = performance.now();
    layout();
    if (still) {
      t = 99;
      frame();
    } else if (!raf) raf = requestAnimationFrame(loop);
  };
  new ResizeObserver(() => {
    layout();
    if (still || !raf) frame();
  }).observe(host);
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (seen && !raf && !still) raf = requestAnimationFrame(loop);
  }).observe(host.parentElement);
  if (document.fonts) document.fonts.ready.then(() => frame());

  /* ── 只在本机预览：切标题候选和画法，记在 localStorage 里，手机框和桌面页一起变 ── */
  const pick = () => {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
    const h1 = document.querySelector('.hero h1');
    const titles = [
      h1.innerHTML,
      ...[...document.getElementById('hero-alts').content.children].map((e) => e.innerHTML),
    ];
    const key = 'vibench-hero-pick';
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    const state = { t: saved.t ?? 0, v: SHOTS[saved.v] ? saved.v : 'a' };
    const box = document.createElement('details');
    box.className = 'pick-hero';
    box.open = innerWidth > 700;
    box.innerHTML =
      `<summary>本机预览：挑首屏</summary>` +
      `<div class="row"><span>标题</span>${titles.map((_, i) => `<button type="button" data-t="${i}">${i + 1}</button>`).join('')}</div>` +
      `<div class="row"><span>画法</span>${Object.entries(SHOTS)
        .map(([k, s]) => `<button type="button" data-v="${k}">${s.name}</button>`)
        .join('')}</div>`;
    document.body.append(box);
    const apply = (again) => {
      h1.innerHTML = titles[state.t] ?? titles[0];
      shot = SHOTS[state.v];
      box.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.t === state.t));
      box.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === state.v));
      localStorage.setItem(key, JSON.stringify(state));
      if (again) restart();
    };
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.t) state.t = +b.dataset.t;
      if (b.dataset.v) state.v = b.dataset.v;
      apply(!!b.dataset.v);
    });
    apply(false);
  };
  pick();
  if (location.hostname === '127.0.0.1') window.__hero = { SHOTS, FLEET: ships, frame, set: (k) => ((shot = SHOTS[k]), restart()) };
  restart();
})();
