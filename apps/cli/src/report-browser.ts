import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function findBrowser() {
  if (process.env.VIBENCH_BROWSER) return Bun.which(process.env.VIBENCH_BROWSER);
  const candidates =
    process.platform === 'darwin'
      ? ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser'].flatMap((name) =>
          ['/Applications', join(homedir(), 'Applications')].map((dir) =>
            join(dir, name + '.app/Contents/MacOS', name),
          ),
        )
      : [
          'google-chrome',
          'google-chrome-stable',
          '/opt/google/chrome/chrome',
          'microsoft-edge',
          'microsoft-edge-stable',
          '/opt/microsoft/msedge/msedge',
          'chromium',
          'chromium-browser',
          'brave-browser',
          'brave',
        ];
  for (const name of candidates) {
    const path = Bun.which(name);
    if (path) return path;
  }
  return null;
}

export async function readCard(browser: string, page: string, kind: 'wide' | 'tall') {
  const profile = await mkdtemp(join(tmpdir(), 'vibench-report-'));
  try {
    const url = pathToFileURL(page);
    url.hash = 'card=' + kind;
    const child = Bun.spawn(
      [
        browser,
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--user-data-dir=' + profile,
        '--virtual-time-budget=5000',
        '--dump-dom',
        url.href,
      ],
      {
        env: { HOME: homedir(), PATH: process.env.PATH, TMPDIR: tmpdir() },
        stdout: 'pipe',
        stderr: 'ignore',
        timeout: 15000,
        killSignal: 'SIGKILL',
      },
    );
    const [dom, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (child.signalCode) throw new Error('浏览器超时或被中止');
    if (code !== 0) throw new Error('浏览器退出码 ' + code);
    const encoded = /<img id="report-png" src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(dom)?.[1];
    if (!encoded) throw new Error(dom.includes('data-card="error"') ? '页面画图失败' : '页面没有返回完整图片');
    return Buffer.from(encoded, 'base64');
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}
