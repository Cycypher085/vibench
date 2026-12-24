// The website as a visitor gets it, compared with the folder it was published from. Reads only.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Another address only for a rehearsal against a Worker on this machine. */
export const ORIGIN = process.env.SITE_ORIGIN ?? 'https://vibench.dev';

export const get = (path: string, init: RequestInit = {}) =>
  fetch(new URL(path, ORIGIN), { redirect: 'manual', signal: AbortSignal.timeout(40_000), ...init });

/** Where Cloudflare serves a file of the folder: pages without `.html`, an index as its folder. */
export const addressOf = (file: string) => '/' + file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');

/** `_headers` and `_redirects` are rules, and nobody can download them. */
const rules = ['_headers', '_redirects'];

function filesIn(dist: string): string[] {
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((file) => !rules.includes(file))
    .sort();
}

async function pageProblem(dist: string, file: string): Promise<string | undefined> {
  const missing = file === '404.html';
  const path = missing ? '/no-such-page' : addressOf(file);
  const answer = await get(path);
  if (answer.status !== (missing ? 404 : 200)) return `${path}：HTTP ${answer.status}`;
  const bytes = Buffer.from(await answer.arrayBuffer());
  const wanted = readFileSync(join(dist, file));
  if (!bytes.equals(wanted))
    return `${path}：和拼出的 ${file} 不同（线上 ${bytes.length} 字节，拼出 ${wanted.length}）`;
}

/** Each line of `_redirects`: the first answer already names the address it leads to. */
async function redirectProblem(line: string): Promise<string | undefined> {
  const [from, to, status] = line.split(/\s+/);
  const answer = await get(from);
  const location = answer.headers.get('location');
  if (answer.status !== Number(status) || location !== to)
    return `${from}：HTTP ${answer.status} 到 ${location}，应为 ${status} 到 ${to}`;
}

/** Every address that is the Worker's own. It refuses a GET before it looks at anything; a page would be a 404. */
async function routeProblem(path: string): Promise<string | undefined> {
  const answer = await get(path);
  if (answer.status !== 405) return `业务路由 ${path}：GET 应由 Worker 回 405，实际 HTTP ${answer.status}`;
}

export type Capacity = 'open' | 'full' | 'checking';

/** What the survey page shows. Asking counts for the limit of five a minute from one address. */
export async function capacity(): Promise<Capacity> {
  const answer = await get('/survey/capacity', {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: '{}',
  });
  const text = await answer.text();
  const state = answer.status === 200 ? JSON.parse(text).state : undefined;
  if (!['open', 'full', 'checking'].includes(state)) throw Error(`HTTP ${answer.status} ${text.slice(0, 100)}`);
  return state;
}

const shareTags = {
  'og:image': 'https://vibench.dev/og.png',
  'twitter:image': 'https://vibench.dev/og.png',
  'twitter:card': 'summary_large_image',
  'og:site_name': 'Vibench',
};

/** What a chat shows of a link to the website: the picture and four tags of the home page. */
export async function shareProblems(): Promise<string[]> {
  const home = await (await get('/')).text();
  const problems = Object.entries(shareTags)
    .filter(([name, content]) => !new RegExp(`<meta (?:property|name)="${name}" content="${content}">`).test(home))
    .map(([name]) => `首页的分享信息 ${name} 不对或没有`);
  const answer = await get('/og.png');
  const picture = Buffer.from(await answer.arrayBuffer());
  const size = picture.length > 24 ? `${picture.readUInt32BE(16)}×${picture.readUInt32BE(20)}` : '';
  if (answer.status !== 200 || !picture.subarray(1, 4).equals(Buffer.from('PNG')) || size !== '1200×630')
    problems.push(`分享图 /og.png 应是 1200×630 的 PNG，实际 HTTP ${answer.status} ${size}`);
  return problems;
}

/** Runs one check; what it throws is a problem of that check, not the end of the others. */
async function problemsOf(what: string, check: () => Promise<string | string[] | undefined>): Promise<string[]> {
  try {
    return [(await check()) ?? []].flat();
  } catch (error) {
    return [`${what}：${(error as Error).message}`];
  }
}

/** The checks one after another in a few lines, so that a machine does not ask for thirty pages at once. */
async function all(checks: (() => Promise<string[]>)[]): Promise<string[]> {
  const found: string[][] = [];
  const next = checks.entries();
  const line = async () => {
    for (const [index, check] of next) found[index] = await check();
  };
  await Promise.all(Array.from({ length: 6 }, line));
  return found.flat();
}

/** Every file of the folder is what the website serves, byte for byte, and its redirects lead where they say. */
export function pageProblems(dist: string): Promise<string[]> {
  const redirects = readFileSync(join(dist, '_redirects'), 'utf8').split('\n').filter(Boolean);
  return all([
    ...filesIn(dist).map((file) => () => problemsOf(addressOf(file), () => pageProblem(dist, file))),
    ...redirects.map((line) => () => problemsOf(line, () => redirectProblem(line))),
  ]);
}

export const workerProblems = (routes: string[]) =>
  all(routes.map((path) => () => problemsOf(path, () => routeProblem(path))));

export const checkShare = () => problemsOf('分享图和分享信息', shareProblems);
