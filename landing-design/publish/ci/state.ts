// What a version of the website has to be, apart from its pages: which commits it is from, the variables and secrets
// that are declared, the cron triggers and the state of the database.
import { crons, query, type Version } from './cloudflare.ts';

/** wrangler.jsonc, as far as the checks go by it. It has no comments, so it is JSON. */
export interface Config {
  main: string;
  vars: Record<string, string>;
  triggers: { crons: string[] };
  assets: { directory: string; run_worker_first: string[] };
  d1_databases: { binding: string; database_id: string }[];
}

// ---- which commits a version is from ----

export interface Origin {
  /** The commit of the Worker's code. */
  worker: string;
  /** The commit the pages are from. */
  pages: string;
}

/**
 * Written into the version itself, as its message. So the record of the pages that are served is always that of the
 * version that is served, also after going back to an older one.
 */
export const messageFor = ({ worker, pages }: Origin) => `worker=${worker} pages=${pages}`;

/** Versions published by hand, whose message does not say it. */
const byHand: Record<string, Origin> = {
  '1edfa1dd-ebc9-48b6-8761-946aee73f98e': {
    worker: '5c8ddfd6c6ffe4e32a83f61dc07d8d6c45c03084',
    pages: '5c8ddfd6c6ffe4e32a83f61dc07d8d6c45c03084',
  },
};

export function originOf({ id, annotations }: Version): Origin | undefined {
  const found = /^worker=([0-9a-f]{40}) pages=([0-9a-f]{40})$/.exec(annotations?.['workers/message'] ?? '');
  return found ? { worker: found[1], pages: found[2] } : byHand[id];
}

// ---- variables and secrets ----

export interface Declared {
  /** null is a variable that must not be there. */
  vars: Record<string, string | null>;
  /** Names only. */
  secrets: string[];
}

/** The repository's variable SITE_BINDINGS (README「正式变量的声明」). */
export function declared(text = process.env.SITE_BINDINGS): Declared {
  if (!text) throw Error('没有 SITE_BINDINGS：私有仓库的 Actions 变量里要有正式变量的声明');
  const { vars, secrets } = JSON.parse(text) as Declared;
  if (!vars || !Array.isArray(secrets)) throw Error('SITE_BINDINGS 要写成 {"vars":{…},"secrets":[…]}');
  return { vars, secrets };
}

const show = (value: string | null | undefined) => (value == null ? '（没有）' : JSON.stringify(value));

/** What a version has that is not declared, and the other way round. Never says a secret's value: nobody can read it. */
export function bindingProblems({ bindings }: Version, { vars, secrets }: Declared): string[] {
  const has = new Map(bindings.filter(({ type }) => type === 'plain_text').map(({ name, text }) => [name, text]));
  const names = [...new Set([...Object.keys(vars), ...has.keys()])].sort();
  const problems = names
    .filter((name) => (vars[name] ?? undefined) !== has.get(name))
    .map((name) => `变量 ${name}：声明 ${show(vars[name])}，实际 ${show(has.get(name))}`);
  const kept = bindings.filter(({ type }) => type === 'secret_text').map(({ name }) => name);
  for (const name of secrets.filter((name) => !kept.includes(name))) problems.push(`密钥 ${name}：声明了，实际没有`);
  for (const name of kept.filter((name) => !secrets.includes(name))) problems.push(`密钥 ${name}：实际有，没有声明`);
  return problems;
}

/** The declared ones that are there, as a version gets them. */
export const varsOf = ({ vars }: Declared) =>
  Object.fromEntries(Object.entries(vars).filter((entry): entry is [string, string] => entry[1] !== null));

// ---- cron triggers and the database ----

/** This workflow uploads versions, and a version does not carry the triggers. So they have to be right already. */
export async function cronProblems(config: Config): Promise<string[]> {
  const now = (await crons()).sort().join('、');
  const wanted = [...config.triggers.crons].sort().join('、');
  return now === wanted
    ? []
    : [`定时任务：线上是 ${now || '（没有）'}，wrangler.jsonc 写的是 ${wanted}。本流程不改定时任务`];
}

export const databaseOf = (config: Config) => config.d1_databases.find(({ binding }) => binding === 'DB')!.database_id;

export async function appliedMigrations(config: Config): Promise<string[]> {
  const rows = await query<{ name: string }>(databaseOf(config), 'SELECT name FROM d1_migrations ORDER BY id');
  return rows.map(({ name }) => name);
}

/** Counts and states only: no address, no code, no answer. */
export const FACTS = `SELECT
  (SELECT COUNT(*) FROM d1_migrations) migrations,
  (SELECT state FROM survey_trial_current WHERE id=1) state,
  (SELECT COUNT(*) FROM mail_jobs WHERE state IN ('waiting','claimed','ready','sending')) jobs,
  (SELECT hostlimit FROM capacity_state WHERE id=1) hostlimit,
  (SELECT used FROM capacity_state WHERE id=1) used,
  (SELECT COUNT(*) FROM answers) answers`;

export interface Facts {
  migrations: number;
  state: string;
  jobs: number;
  hostlimit: number | null;
  used: number | null;
  answers: number;
}

export const facts = async (config: Config) => (await query<Facts>(databaseOf(config), FACTS))[0];

const labels: Record<keyof Facts, string> = {
  migrations: 'D1 迁移条数',
  state: '公开状态',
  jobs: '在途任务',
  hostlimit: '中转上限',
  used: '中转已用',
  answers: '答卷份数',
};

/** People go on applying meanwhile, so jobs, hosts and answers are only shown. */
export function factsTable(before: Facts, after: Facts): string {
  const rows = (Object.keys(labels) as (keyof Facts)[]).map(
    (key) => `| ${labels[key]} | ${before[key] ?? '—'} | ${after[key] ?? '—'} |`,
  );
  return ['| D1 | 发布前 | 发布后 |', '| --- | --- | --- |', ...rows].join('\n');
}

export const factsProblems = (before: Facts, after: Facts) =>
  (['migrations', 'state', 'hostlimit'] as const)
    .filter((key) => before[key] !== after[key])
    .map((key) => `${labels[key]}：发布前 ${before[key]}，发布后 ${after[key]}`);
