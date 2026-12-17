'use strict';
// Direct-connect spike test page. Results are logged on screen and, whenever the direct
// connection works, also sent to the echo server's JSONL log as a {"report": …} message.
const RELAY = 'wss://relay.vibench.dev/ws';
const CONNECT_TIMEOUT_MS = 15000;
const $ = (id) => document.getElementById(id);
const t0 = performance.now();
const lines = [];
const results = {};

function log(text) {
  const line = `${new Date().toISOString().slice(11, 23)} +${Math.round(performance.now() - t0)}ms ${text}`;
  lines.push(line);
  $('log').textContent = lines.join('\n');
}

function standalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Opens a WebSocket and resolves with { ws, ms } on open, or { error, ms, code } on failure.
function open(url) {
  return new Promise((resolve) => {
    const start = performance.now();
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      resolve({ error: `构造失败：${err.name}: ${err.message}`, ms: 0 });
      return;
    }
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...value, ms: Math.round(performance.now() - start) });
    };
    const timer = setTimeout(() => {
      settle({ error: `超过 ${CONNECT_TIMEOUT_MS} ms 未连上` });
      ws.close();
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => settle({ ws });
    ws.onerror = () => log(`  error 事件（${Math.round(performance.now() - start)} ms）`);
    ws.onclose = (e) =>
      settle({ error: `close code=${e.code} reason=${e.reason || '无'} wasClean=${e.wasClean}`, code: e.code });
  });
}

function roundTrip(ws, payload) {
  return new Promise((resolve) => {
    const start = performance.now();
    ws.onmessage = () => resolve(performance.now() - start);
    ws.send(payload);
  });
}

async function connectDirect() {
  const url = $('direct').value.trim();
  log(`连直连 ${url}`);
  const result = await open(url);
  if (result.ws) {
    log(`  直连 open，用时 ${result.ms} ms`);
    results.directOpenMs = result.ms;
    result.ws.onclose = (e) => log(`  直连关闭 code=${e.code}`);
  } else {
    log(`  直连失败，用时 ${result.ms} ms：${result.error}`);
    results.directError = { ms: result.ms, error: result.error };
  }
  return result.ws;
}

async function directRtt(ws) {
  const own = !ws;
  ws = ws || (await connectDirect());
  if (!ws) return;
  const samples = [];
  for (let i = 0; i < 20; i++) samples.push(await roundTrip(ws, `ping ${i}`));
  results.directRttMs = { median: Math.round(median(samples) * 10) / 10, samples: samples.map(Math.round) };
  log(`直连往返 ×20：中位数 ${results.directRttMs.median} ms（${results.directRttMs.samples.join(', ')}）`);
  if (own) ws.close();
}

async function relayHandshake() {
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const result = await open(RELAY);
    if (!result.ws) {
      log(`中转握手第 ${i + 1} 次失败（${result.ms} ms）：${result.error}`);
      continue;
    }
    samples.push(result.ms);
    result.ws.onclose = null;
    result.ws.close();
  }
  if (samples.length) {
    results.relayOpenMs = { median: median(samples), samples };
    log(`中转握手 ×${samples.length}：中位数 ${median(samples)} ms（${samples.join(', ')}）`);
  }
}

async function permission() {
  if (!navigator.permissions) {
    log('权限：没有 navigator.permissions');
    results.permission = 'no-api';
    return;
  }
  results.permission = {};
  for (const name of ['local-network', 'local-network-access', 'loopback-network']) {
    try {
      const status = await navigator.permissions.query({ name });
      results.permission[name] = status.state;
      log(`权限 ${name}：${status.state}`);
    } catch (err) {
      results.permission[name] = `不支持（${err.name}）`;
      log(`权限 ${name}：不支持（${err.name}）`);
    }
  }
}

function sendReport(ws, label) {
  const report = {
    label,
    tag: $('tag').value,
    ua: navigator.userAgent,
    standalone: standalone(),
    results,
    log: lines.join('\n'),
  };
  ws.send(JSON.stringify({ report }));
  log('报告已发到 Atlas');
}

async function runAll() {
  log(`=== 全部测一遍：${$('tag').value || '（没填设备标签）'}，standalone=${standalone()}`);
  await permission();
  const ws = await connectDirect();
  if (ws) await directRtt(ws);
  await relayHandshake();
  await permission();
  if (ws) {
    sendReport(ws, 'all');
    ws.close();
  } else {
    log('直连不通，报告没法发到 Atlas：请点「复制日志」把日志发给 agent');
  }
  log('=== 完成');
}

async function hold() {
  const ws = await connectDirect();
  if (!ws) return;
  log('挂 10 分钟，每 20 秒一次心跳；期间别关页面、别锁屏');
  const started = performance.now();
  const beats = [];
  let closed = null;
  ws.onclose = (e) => {
    closed = { code: e.code, afterS: Math.round((performance.now() - started) / 1000) };
    log(`  直连在 ${closed.afterS} s 时关闭 code=${e.code}`);
  };
  while (!closed && performance.now() - started < 600000) {
    await new Promise((r) => setTimeout(r, 20000));
    if (closed) break;
    const ms = Math.round(await roundTrip(ws, 'heartbeat'));
    beats.push(ms);
    log(`  心跳 ${beats.length}：${ms} ms`);
  }
  results.hold = { closed, beats: beats.length, medianMs: beats.length ? median(beats) : null };
  log(closed ? '挂机中断' : '挂满 10 分钟，没有断开');
  if (!closed) {
    sendReport(ws, 'hold');
    ws.close();
  }
}

$('tag').value = localStorage.getItem('spike-tag') || '';
$('tag').addEventListener('change', () => localStorage.setItem('spike-tag', $('tag').value));
$('all').onclick = runAll;
$('connect').onclick = async () => (await connectDirect())?.close();
$('rtt').onclick = () => directRtt();
$('relay').onclick = relayHandshake;
$('perm').onclick = permission;
$('hold').onclick = hold;
$('copy').onclick = async () => {
  await navigator.clipboard.writeText(`${$('tag').value}\n${navigator.userAgent}\n${lines.join('\n')}`);
  log('日志已复制');
};
log(`UA: ${navigator.userAgent}`);
log(`standalone=${standalone()}`);
