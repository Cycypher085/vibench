import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CoordinatorWorkReport, CoordinatorWorkReportCommits, ReportLabel, ReportSubject } from '@vibench/http';
import { type Browser, type BrowserType, chromium, webkit } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildReportTemplate } from '../../build/work-report-template.ts';
import { fillTemplate } from '@vibench/work-report/template.ts';
import { toPublicReport } from '@vibench/work-report/public.ts';
import releaseData from '../../src/storybook/data/work-report-release.json';

// The exported web page (kb/plans/2026-12-17-work-report 验收标准 6、7、8): the template built for real, the
// one-day record in it with a mark in every text field of the original, opened from a file with no network in
// Chromium and WebKit. Nothing marked may be in the file or on the page; the chart is first, a click opens the
// replay; a title with </script> in it does not break the page. The wide and the tall chart (the two PNGs are
// drawn from the same SVGs) say the same title and numbers.

const SECRET = 'SECRETMARK';
/** Text the user has not let out yet (a title with a web address in it): not in the file either. */
const PENDING = 'PENDINGMARK';
const TITLE = '</script><script>p=1';

const release = releaseData as unknown as { report: CoordinatorWorkReport; commits: CoordinatorWorkReportCommits };

/** The record with every text field marked: titles, names, roles, file and commit titles. */
function marked() {
  const report = structuredClone(release.report);
  const names = new Map(report.workers.map((w, i) => [w.name, `${SECRET}-worker-${i}`]));
  const rename = (name: string) => names.get(name) ?? `${SECRET}-${name}`;
  report.title = `${SECRET} 总标题`;
  report.workers = report.workers.map((w) => ({ ...w, name: rename(w.name), role: w.role && `${SECRET}-${w.role}` }));
  report.tasks = report.tasks.map((t) => ({
    ...t,
    title: `${SECRET} 原文 ${t.n}`,
    assigned: t.assigned.map((a) => ({ ...a, worker: rename(a.worker) })),
  }));
  report.questions = report.questions.map((q) => ({ ...q, worker: q.worker && rename(q.worker) }));
  report.artifacts = report.artifacts.map((a) => ({ ...a, title: `${SECRET} 文件`, worker: rename(a.worker) }));
  report.you = report.you.map((y) => ({ ...y, worker: y.worker && rename(y.worker) }));
  const commits: CoordinatorWorkReportCommits =
    release.commits.state === 'ready'
      ? {
          ...release.commits,
          commits: release.commits.commits.map((c) => ({
            ...c,
            title: `${SECRET} 提交`,
            worker: c.worker && rename(c.worker),
          })),
        }
      : release.commits;
  return { report, commits };
}

/** A quarter of the Tasks each: let out, hidden, never rewritten, waiting to be looked at. */
function labels(report: CoordinatorWorkReport): ReportLabel[] {
  const label = (subject: ReportSubject, source: string, text: string | null, extra: Partial<ReportLabel> = {}) => ({
    subject,
    source,
    text,
    hidden: false,
    check: false,
    allowed: false,
    by: 'user' as const,
    confirmedText: null,
    updatedAt: report.asOf,
    ...extra,
  });
  const out: ReportLabel[] = [label('coordinator', report.title, TITLE, { allowed: true })];
  for (const t of report.tasks) {
    const subject = `task:${t.n}` as const;
    if (t.n % 4 === 0) out.push(label(subject, t.title, `公开任务 ${t.n}`));
    if (t.n % 4 === 1) out.push(label(subject, t.title, null, { hidden: true }));
    if (t.n % 4 === 3) out.push(label(subject, t.title, `去 ${PENDING}.example.com 看`));
  }
  const role = report.workers.find((w) => w.role)!.role!;
  out.push(label(`role:${role}`, role, '开发'));
  return out;
}

let dir: string;
let file: string;
let html: string;

beforeAll(async () => {
  const { report, commits } = marked();
  const pub = toPublicReport(
    { report, labels: labels(report), rewrite: null, checkNames: [] },
    commits,
    'Asia/Shanghai',
  );
  html = fillTemplate(await buildReportTemplate(), pub);
  dir = mkdtempSync(path.join(tmpdir(), 'vibench-work-report-export-'));
  file = path.join(dir, 'report.html');
  writeFileSync(file, html);
}, 60_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

it('文件里没有任何原文，只有放出的标题', () => {
  expect(html).not.toContain(SECRET);
  expect(html).not.toContain(PENDING);
  expect(html).toContain('公开任务 4');
  expect(html).toContain('开发');
  // The title is data, written with its < escaped.
  expect(html).toContain('\\u003c/script>\\u003cscript>p=1');
});

describe.each<[string, BrowserType]>([
  ['Chromium', chromium],
  ['WebKit', webkit],
])('%s 里断网打开', (_name, type) => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await type.launch();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  async function open(width: number, height: number) {
    const context = await browser.newContext({ viewport: { width, height } });
    // No network: anything but the file itself is refused, and listed.
    await context.route(/^(?!file:)/, (route) => route.abort());
    const page = await context.newPage();
    const requests: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith('file:')) requests.push(request.url());
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(pathToFileURL(file).href);
    const chart = page.getByRole('img', { name: /Coordinator 工作报告/ }).first();
    await chart.waitFor({ timeout: 10_000 }).catch((error: Error) => {
      throw new Error(`${error.message}\n${errors.join('\n')}`);
    });
    return { context, page, requests, chart };
  }

  it('先是图，点了进入回放；不发任何请求；标题里的 </script> 只是文字', async () => {
    const { context, page, requests } = await open(1440, 1000);
    expect(await page.title()).toBe(`${TITLE} · 工作报告`);
    expect(await page.evaluate(() => (window as { p?: number }).p)).toBeUndefined();
    await page.getByRole('button', { name: /是怎么过的$/ }).click();
    await page.getByRole('slider', { name: '时间' }).waitFor();
    const text = await page.evaluate(() => document.documentElement.outerHTML);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(PENDING);
    expect(text).toContain('未公开的任务');
    expect(requests).toEqual([]);
    await context.close();
  });

  it('电脑上是横版，手机上是竖版，两张写的标题和数字一样', async () => {
    const wide = await open(1440, 1000);
    const tall = await open(390, 844);
    const read = (page: typeof wide.page) =>
      page.evaluate(() => {
        const cover = document.querySelector('.cover-img')!;
        const svgs = [...cover.querySelectorAll('svg')];
        const numbers = svgs.flatMap((svg) =>
          [...svg.querySelectorAll('text')]
            .map((t) => t.textContent ?? '')
            // Layout, not content: the axis's clock marks (the wide chart has more of them), and a gap's note,
            // written only where the gap is wide enough (the design's draw.js).
            .filter((text) => !/^\d{1,2}:\d{2}$/.test(text) && !/^停了 |个问题在等/.test(text))
            .flatMap((text) => text.match(/\d+(?:\.\d+)?/g) ?? []),
        );
        return {
          size: svgs[0]!.getAttribute('viewBox'),
          say: cover.getAttribute('aria-label'),
          html: cover.innerHTML,
          numbers,
        };
      });
    const [a, b] = [await read(wide.page), await read(tall.page)];
    expect(a.size).toBe('0 0 1600 900');
    expect(b.size).toBe('0 0 1080 1440');
    expect(a.say).toBe(b.say);
    expect(a.say).toContain(TITLE);
    expect(new Set(a.numbers)).toEqual(new Set(b.numbers));
    for (const svg of [a.html, b.html]) {
      expect(svg).not.toContain(SECRET);
      expect(svg).not.toContain(PENDING);
    }
    await wide.context.close();
    await tall.context.close();
  });
});
