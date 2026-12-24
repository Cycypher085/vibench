// What Cloudflare has of the website's Worker, read from its API: the version that is served, its bindings, the cron
// triggers and the database. Nothing here changes anything; uploading and serving a version is Wrangler's (publish.ts).
// Wrangler goes by the same three variables, so both talk to the same account, and to the same stand-in in a test.
export const WORKER = 'vibench-site';

const base = () => process.env.CLOUDFLARE_API_BASE_URL ?? 'https://api.cloudflare.com/client/v4';

interface Answer<T> {
  success: boolean;
  errors?: { code: number; message: string }[];
  result: T;
}

async function ask<T>(path: string, body?: object): Promise<T> {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!account || !token) throw Error('缺少 CLOUDFLARE_ACCOUNT_ID 或 CLOUDFLARE_API_TOKEN');
  const response = await fetch(`${base()}/accounts/${account}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status >= 500) throw Error(`Cloudflare 暂时没有答复 ${path}：HTTP ${response.status}`);
  const answer = (await response.json()) as Answer<T>;
  if (answer.success) return answer.result;
  const errors = (answer.errors ?? []).map(({ code, message }) => `${code} ${message}`).join('；');
  throw Error(`Cloudflare 拒绝了 ${path}：HTTP ${response.status} ${errors}`);
}

export interface Binding {
  name: string;
  type: string;
  /** The value, of a `plain_text` one. */
  text?: string;
}

export interface Version {
  id: string;
  annotations?: Record<string, string>;
  bindings: Binding[];
  assets?: { config?: { run_worker_first?: string[] } };
}

export const version = (id: string) => ask<Version>(`workers/workers/${WORKER}/versions/${id}`);

interface Deployment {
  versions: { version_id: string; percentage: number }[];
}

/** The versions that got all the traffic, the one that has it now first. Refuses while two versions share it. */
export async function served(): Promise<string[]> {
  const { deployments } = await ask<{ deployments: Deployment[] }>(`workers/scripts/${WORKER}/deployments`);
  const whole = deployments.map(({ versions }) => (versions.length === 1 ? versions[0].version_id : undefined));
  if (!whole[0]) throw Error('线上的流量没有全部给一个版本，先查清是谁在切');
  return whole.filter((id) => id !== undefined);
}

export async function crons(): Promise<string[]> {
  const { schedules } = await ask<{ schedules: { cron: string }[] }>(`workers/scripts/${WORKER}/schedules`);
  return schedules.map(({ cron }) => cron);
}

/** One statement that only reads; the token cannot do more. */
export async function query<T>(database: string, sql: string): Promise<T[]> {
  const [{ results }] = await ask<{ results: T[] }[]>(`d1/database/${database}/query`, { sql });
  return results;
}
