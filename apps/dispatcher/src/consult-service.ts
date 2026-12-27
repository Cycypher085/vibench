// Separate process. Never attaches to desktop threads or to a normal Dispatcher slot.
import { chmodSync, lstatSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { consultation } from './agents/codex/consult.ts';

import { ProjectCopy, projectAgent } from './project-copy.ts';

type Run = {
  id: string;
  version: string;
  title: string;
  state: string;
  created: number;
  response?: string;
  task: boolean;
  ended?: number;
};
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function inbox(copy?:ProjectCopy) {
  const generation = randomUUID(),
    threadId = randomUUID();
  const confirmedActions: string[] = [];
  const runs: Run[] = [],
    seen = new Map<string, { digest: string; value: Promise<Response> }>();
  let owner = '',
    active: Run | undefined;
  const finish = (text: string, status: string) => {
    if (!active) return;
    active.state = status === 'completed' ? 'done' : status === 'interrupted' ? 'cancelled' : 'failed';
    active.version = randomUUID();
    active.response = text;
    active.ended = Date.now();
    active = undefined;
  };
  const editor=copy?projectAgent(copy,finish):undefined;
  const refuse = (status = 409) => new Response(null, { status });
  const replay = async (value: Promise<Response>) => {
    const r = await value;
    return new Response(await r.clone().text(), { status: r.status });
  };
  async function handle(
    agent: Awaited<ReturnType<typeof consultation>>,
    device: string,
    op: string,
    body: Record<string, string>,
  ) {
    if (!/^[a-f0-9]{64}$/.test(device) || (owner && owner !== device)) return refuse(403);
    const projectAllowed=copy?.enabled(device)??false;
    const project=body.project!==undefined;
    if(project&&(op!=='messages'||!['review','edit','status'].includes(body.project!)))return refuse();
    if (op === 'snapshot') {
      return Response.json({
        threadId,
        generation,
        label:'Codex',projectAccess:projectAllowed,
        target: 'codex',
        observedAt: Date.now(),
        revision: hash(JSON.stringify([runs, confirmedActions,projectAllowed])),
        confirmedActions,
        waiting: [],
        runs: runs.filter(r=>!r.task||projectAllowed),
        models: agent.models.map((m) => ({
          ...m,
          source: 'cloud',
          availability: 'available',
          resident: null,
          calls:
            m.id !== agent.model
              ? []
              : runs.map((r) => ({ id: r.id, runIds: [r.id], state: r.state, started: r.created, ended: r.ended })),
        })),
      });
    }
    const { requestId = '', text = '', kind, targetId, version } = body;
    if ((project && !projectAllowed) || body.threadId !== threadId || body.generation !== generation || body.target !== 'codex' || !requestId)
      return refuse();
    const digest = hash(JSON.stringify([op, body]));
    const prior = seen.get(requestId);
    if (prior) return prior.digest === digest ? replay(prior.value) : refuse();
    if (seen.size >= 1024) return refuse(429);
    const send = async () => {
      if (op === 'messages' && !active && text.trim() && text.length <= 4000 && !body.task) {
        owner = device;
        const r: Run = {
          id: requestId,
          version: randomUUID(),
          title: text,
          state: 'running',
          task: project,
          created: Date.now(),
        };
        runs.push(r);
        if (runs.length > 40) runs.shift();
        active = r;
        try{
          if(project) await editor!.start(device,body.project==='status'?'状态':(body.project==='edit'?'修改副本：':'只读检查：')+text);
          else await agent.start(text);
        }catch{
          if(active===r)finish('没有完成这次请求，请核对连接。','failed');
          return refuse(503);
        }
        return Response.json({ messageId: r.id, requestId, state: r.state });
      }
      if (
        op === 'actions' &&
        kind === 'cancel' &&
        active &&
        active.id === targetId &&
        active.version === version &&
        active.state === 'running'
      ) {
        const r = active;
        r.state = 'stopping';
        r.version = randomUUID();
        try {
          if(r.task) editor?.cancel();
          else await agent.cancel();
          confirmedActions.push(requestId);
          if (confirmedActions.length > 32) confirmedActions.shift();
        } catch {
          if (active === r) r.state = 'running';
          return refuse();
        }
        return Response.json({ messageId: r.id, requestId, state: r.state });
      }
      return refuse();
    };
    const value = send().catch(() => refuse(503));
    seen.set(requestId, { value, digest });
    return replay(value);
  }
  return { finish, handle };
}

if (import.meta.main) {
  const dir = process.env.VIBENCH_MOBILE_DIR!;
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid!() || st.mode & 0o077) throw Error('private directory required');
  const secret = randomBytes(32).toString('hex'),
    path = join(dir, 'codex.sock');
  let copy:ProjectCopy|undefined;
  if(process.env.VIBENCH_PROJECT_COPY){
    try { copy=new ProjectCopy(process.env.VIBENCH_PROJECT_COPY); }
    catch { /* a missing or invalid grant disables only project tools */ }
  }
  const queue = inbox(copy);
  const agent = await consultation('codex', queue.finish, () => {
    process.exitCode = 1;
    process.exit(1);
  });
  process.umask(0o077);
  const server = Bun.serve({
    unix: path,
    maxRequestBodySize: 32768,
    async fetch(req) {
      if (req.method !== 'POST' || req.headers.get('Authorization') !== 'Bearer ' + secret)
        return new Response(null, { status: 403 });
      try {
        const { device, op, body } = (await req.json()) as { device: string; op: string; body: Record<string, string> };
        return await queue.handle(agent, device, op, body);
      } catch {
        return new Response(null, { status: 400 });
      }
    },
  });
  chmodSync(path, 0o600);
  const tmp = join(dir, randomUUID());
  writeFileSync(tmp, secret, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, join(dir, 'codex.key'));
  for (const s of ['SIGTERM', 'SIGINT'])
    process.once(s, () => {
      void server.stop(true);
      void agent.close();
    });
}
