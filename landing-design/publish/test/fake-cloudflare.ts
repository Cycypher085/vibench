// A stand-in for the part of Cloudflare's API that ci/ and Wrangler use for the website's Worker, on this machine. The
// answers have the shapes the real one gave on 2026-12-22. The database is a real SQLite with our migrations, public as
// the real one is. For test/rehearse-deploy.ts, with the real Wrangler, and deploy/test/site-deploy.test.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';

const folder = new URL('../worker/migrations/', import.meta.url);

/** The bindings of the Worker, as SITE_BINDINGS declares them. */
export const DECLARED = {
  vars: {
    ACCESS_CODE_FORMAT: null,
    ACCESS_KEY_VERSION: '1',
    MAIL_DAILY_LIMIT: '8',
    MAIL_ENABLED: 'true',
    MAIL_FROM: 'Vibench <vibench@intake.llc>',
    SURVEY_MODE: 'public',
  } as Record<string, string | null>,
  secrets: ['ACCESS_KEY', 'ACCESS_SYNC_SECRET', 'EXPORT_TOKEN_HASH', 'RESEND_API_KEY'],
};

interface Binding {
  name: string;
  type: string;
  text?: string;
}
export interface FakeVersion {
  id: string;
  created_on: string;
  annotations: Record<string, string>;
  bindings: Binding[];
  assets: { config: Record<string, unknown> };
}

export function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)');
  for (const name of readdirSync(folder).sort()) {
    db.exec(readFileSync(new URL(name, folder), 'utf8'));
    db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
  }
  db.exec(`UPDATE survey_trial_current SET state='stopped',stopped_at=1; UPDATE survey_trial_current SET state='public';
    INSERT INTO capacity_state(id,hostlimit,used,at) VALUES(1,300,10,1)`);
  return db;
}

const bindingsOf = ({ vars, secrets }: typeof DECLARED): Binding[] => [
  ...Object.entries(vars).flatMap(([name, text]) => (text === null ? [] : [{ name, text, type: 'plain_text' }])),
  ...secrets.map((name) => ({ name, type: 'secret_text' })),
];

async function bodyOf(request: IncomingMessage): Promise<Response> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': request.headers['content-type'] ?? '' } });
}

export async function fakeCloudflare(options: { message?: string; routes?: string[] } = {}) {
  const live: FakeVersion = {
    id: randomUUID(),
    created_on: '2026-12-22T15:21:59.963175Z',
    annotations: options.message ? { 'workers/message': options.message } : {},
    bindings: bindingsOf(DECLARED),
    assets: { config: { run_worker_first: options.routes ?? [] } },
  };
  const state = {
    /** The one uploaded last is the last. */
    versions: [live],
    /** The one that is served is the first. */
    deployments: [[{ version_id: live.id, percentage: 100 }]],
    crons: ['* * * * *'],
    db: database(),
    /** `<method> <path>` of every call. */
    calls: [] as string[],
    /** A call that has the text in it is refused, as a token without the permission is. */
    refuse: '',
    /** Changes an uploaded version before it is kept. */
    tamper: (_version: FakeVersion) => {},
  };

  /** What Wrangler sends with an upload; a secret is only named, and taken over from the version before. */
  async function upload(request: IncomingMessage): Promise<object> {
    const form = await (await bodyOf(request)).formData();
    const metadata = JSON.parse(String(form.get('metadata')));
    const latest = state.versions.at(-1)!;
    const version: FakeVersion = {
      id: randomUUID(),
      created_on: new Date().toISOString(),
      annotations: metadata.annotations ?? {},
      bindings: metadata.bindings.map((binding: Binding) =>
        binding.type === 'inherit' ? latest.bindings.find(({ name }) => name === binding.name)! : binding,
      ),
      assets: { config: metadata.assets?.config ?? {} },
    };
    const kept: string[] = metadata.keep_bindings ?? [];
    const named = new Set(version.bindings.map(({ name }) => name));
    version.bindings.push(...latest.bindings.filter(({ name, type }) => kept.includes(type) && !named.has(name)));
    state.tamper(version);
    state.versions.push(version);
    return { id: version.id, startup_time_ms: 1, metadata: {}, resources: { script: {} } };
  }

  async function serve(request: IncomingMessage): Promise<object> {
    const { versions } = (await (await bodyOf(request)).json()) as { versions: (typeof state.deployments)[0] };
    state.deployments.unshift(versions);
    return { id: randomUUID(), versions };
  }

  async function answer(request: IncomingMessage, path: string): Promise<unknown> {
    const post = request.method === 'POST';
    const id = /\/versions\/([0-9a-f-]{36})$/.exec(path)?.[1];
    if (id) {
      const version = state.versions.find((other) => other.id === id);
      if (!version) return undefined;
      // The older path, which is Wrangler's, has it all under other names.
      if (path.includes('/workers/workers/')) return version;
      return { id, number: 1, metadata: { created_on: version.created_on }, annotations: version.annotations, resources: { bindings: [], script: {}, script_runtime: {} } };
    }
    if (path.endsWith('/versions')) return post ? upload(request) : { items: state.versions };
    if (path.endsWith('/deployments'))
      return post ? serve(request) : { deployments: state.deployments.map((versions) => ({ versions, created_on: '2026-12-22T15:22:01Z' })) };
    if (path.endsWith('/schedules')) return { schedules: state.crons.map((cron) => ({ cron })) };
    if (path.endsWith('/secrets')) return state.versions.at(-1)!.bindings.filter(({ type }) => type === 'secret_text');
    if (path.endsWith('/assets-upload-session')) return { jwt: 'uploaded', buckets: [] };
    if (path.includes('/workers/services/'))
      return {
        default_environment: { environment: 'production', script: { last_deployed_from: 'wrangler', tag: 't' } },
      };
    if (/\/d1\/database\/[^/]+\/query$/.test(path)) {
      const { sql } = (await (await bodyOf(request)).json()) as { sql: string };
      return [{ results: state.db.prepare(sql).all(), success: true, meta: {} }];
    }
    return {};
  }

  const server = createServer(async (request, response) => {
    const { pathname: path } = new URL(request.url!, 'http://localhost');
    const call = `${request.method} ${path}`;
    state.calls.push(call);
    const refused = !!state.refuse && call.includes(state.refuse);
    const result = refused ? undefined : await answer(request, path);
    const success = result !== undefined;
    response.writeHead(success ? 200 : refused ? 403 : 404, { 'content-type': 'application/json' });
    const errors = success
      ? []
      : [{ code: refused ? 10000 : 10007, message: refused ? 'Authentication error' : 'not found' }];
    response.end(JSON.stringify({ success, errors, messages: [], result: result ?? null }));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return Object.assign(state, {
    live: live.id,
    /** For the scripts in ci/ and for Wrangler. */
    env: {
      CLOUDFLARE_API_BASE_URL: `http://127.0.0.1:${port}/client/v4`,
      CLOUDFLARE_ACCOUNT_ID: 'test-account',
      CLOUDFLARE_API_TOKEN: 'test-token',
      SITE_BINDINGS: JSON.stringify(DECLARED),
    },
    /** The version that is served. */
    now: () => state.deployments[0][0].version_id,
    close() {
      server.close();
      server.closeAllConnections();
      state.db.close();
    },
  });
}
