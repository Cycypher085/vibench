import { z } from 'zod';
import { lstatSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export function permitted(method: string, path: string) {
  if (method === 'GET')
    return /^\/api\/(?:version|auth\/(?:me|methods)|companion\/(?:snapshot|asset|desk|journal))$/.test(path);
  return (
    method === 'POST' &&
    /^\/api\/(?:auth\/(?:logout|passkey\/(?:login(?:\/options)?|link|register(?:\/options)?))|companion\/(?:messages|actions))$/.test(
      path,
    )
  );
}
const id = z.string().regex(/^[a-zA-Z0-9_.:-]{1,128}$/),
  target = z.enum(['assistant', 'codex']);
const scope = { target, threadId: id, generation: id, requestId: z.string().uuid() };
const text = z
  .string()
  .min(1)
  .max(4000)
  .refine((v) => !!v.trim());
export const message = z
  .object({ ...scope, text, project:z.enum(['review','edit','status']).optional(), task: z.enum(['draft', 'review', 'inquiry']).optional() })
  .strict()
  .refine((v) => (!v.task || v.target === 'assistant') && (!v.project || v.target === 'codex'));
export const action = z
  .object({ ...scope, kind: z.enum(['answer', 'cancel']), targetId: id, version: id, answer: text.optional() })
  .strict()
  .refine((v) =>
    v.kind === 'answer' ? v.target === 'assistant' && !!v.answer && v.answer.length <= 600 : v.answer === undefined,
  );
export const snapshot = z.object({ target }).strict();
export const asset = z
  .object({ slot: z.enum(['poster', 'film', 'icon']), offset: z.coerce.number().int().min(0).max(10000000) })
  .strict();
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const media = z.object({ size: z.number().int().min(1).max(10000000), sha256: digest });
const run = z.object({
  id,
  version: id,
  title: z.string(),
  task: z.boolean(),
  created: z.number(),
  state: id,
  response: z.string().optional(),
});
const call = z.object({ id, started: z.number(), ended: z.number().optional(), state: id, runIds: z.array(id) });
const model = z.object({
  id: z.string(),
  availability: z.enum(['available', 'unknown']),
  source: z.enum(['cloud', 'local']),
  resident: z.boolean().nullable(),
  calls: z.array(call),
  efforts: z.array(id).optional(),
});
const view = z.object({
  target,
  label: z.string().max(32),
  projectAccess: z.boolean().optional(),
  edition: z.object({style:z.enum(['atlas','bloom','noir']),seed:z.number().int().min(1).max(999999)}).strict().optional(),
  revision: id,
  threadId: id,
  generation: id,
  observedAt: z.number(),
  runs: z.array(run).max(120),
  confirmedActions: z.array(z.string().uuid()).max(32).optional(),
  models: z.array(model),
  waiting: z.array(z.object({ id, title: z.string(), options: z.array(z.string()) })),
  assets: z.object({ poster: media.optional(), film: media.optional(), icon: media.optional() }).optional(),
});
export const journal = z.object({generation:id,entry:z.union([z.literal('index'),z.string().uuid()])}).strict();
const publicLink = z.string().url().max(1200).refine(value => {
  try { const u=new URL(value); return u.protocol==='https:' && !u.username && !u.password && !u.port; }
  catch { return false; }
});
const entry = z.object({
  id:z.string().uuid(), kind:z.enum(['guide','note']), title:z.string().max(140),
  state:z.enum(['writing','ready','partial']), created:z.number().int().nonnegative(),
});
export const journalView=z.object({
  generation:id,editionAt:z.number().int().nonnegative(),
  news:z.array(z.object({section:z.string().max(24),source:z.string().max(70),
    title:z.string().max(220),url:publicLink,published:z.number().int().nonnegative(),summary:z.string().max(380).optional()})).max(16),
  entries:z.array(entry).max(60),
  article:entry.extend({
    body:z.string().max(16000),
    places:z.array(z.object({name:z.string().max(100),url:publicLink,
      address:z.string().max(260).optional(),phone:z.string().regex(/^[+0-9() .-]{5,35}$/).optional(),
      photo:z.string().max(64000).regex(/^\/9j\/[a-zA-Z0-9+/]+=*$/).optional(),caption:z.string().max(80).optional(),
      checked:z.number().int().nonnegative().optional()})).max(6),
  }).optional(),
});
const receipt = z.object({ requestId: id, messageId: id, state: id });
const chunk = z.object({
  offset: z.number(),
  data: z
    .string()
    .max(300000)
    .regex(/^[a-zA-Z0-9+/]+=*$/),
});
function local(dir: string, name: string, device: string, op: string, body: object) {
  const socketPath = join(dir, name + '.sock'),
    key = join(dir, name + '.key');
  for (const path of [dir, socketPath, key]) {
    const s = lstatSync(path);
    if (
      s.uid !== process.getuid!() ||
      s.mode & 0o077 ||
      !(path === dir ? s.isDirectory() : path === key ? s.isFile() : s.isSocket())
    )
      throw Error('private transport required');
  }
  const secret = readFileSync(key, 'utf8');
  if (!/^[0-9a-f]{64}$/.test(secret)) throw Error('unavailable');
  return new Promise<{ status: number; data: string }>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        method: 'POST',
        path: '/',
        agent: false,
        signal: AbortSignal.timeout(9000),
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (s) => {
          data += s;
          if (data.length > 1000000) req.destroy(Error('oversize'));
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 500, data }));
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ device, op, body }));
  });
}
export async function forward(
  dir: string,
  passkey: string,
  op: 'messages' | 'actions' | 'snapshot' | 'asset' | 'journal',
  body: { target?: 'codex' | 'assistant'; requestId?: string; offset?: number; generation?:string; entry?:string },
) {
  const fail = (status: number) =>
    Response.json({ error: { code: 'companion_unavailable', message: '请核对当前会话与回执' } }, { status });
  try {
    const name = op === 'asset' || op === 'journal' ? 'assistant' : body.target;
    if (!name) return fail(400);
    const device = createHash('sha256')
      .update('mobile-v1\0' + passkey)
      .digest('hex');
    const { status, data } = await local(dir, name, device, op, body);
    if (status !== 200) return fail([400, 403, 409, 429].includes(status) ? status : 503);
    const value = JSON.parse(data);
    if (op === 'journal') {
      const result=journalView.parse(value);
      if (result.generation!==body.generation || (result.article?.id ?? 'index')!==body.entry) return fail(409);
      return Response.json(result,{headers:{'Cache-Control':'no-store'}});
    }
    if (op === 'snapshot' && (value.target !== name || Math.abs(Date.now() - value.observedAt) > 30000))
      return fail(503);
    if (op === 'asset' ? value.offset !== body.offset : op !== 'snapshot' && value.requestId !== body.requestId)
      return fail(503);
    return Response.json((op === 'snapshot' ? view : op === 'asset' ? chunk : receipt).parse(value), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return fail(503);
  }
}

// Owner-issued read capability. A handset cannot pick a directory or a native thread.
// Read on every desk projection; removing the file or the device revokes the next read.
export function projectGrants(dir:string,passkey:string,now=Date.now()) {
  const empty=new Map<string,string>();
  try {
    const path=join(dir,'projects.json'),st=lstatSync(path),parent=lstatSync(dir);
    if(!parent.isDirectory()||!st.isFile()||st.size>65536||st.nlink!==1||
      [parent,st].some(s=>s.uid!==process.getuid!()||!!(s.mode&0o077)))return empty;
    const device=createHash('sha256').update('mobile-v1\0'+passkey).digest('hex');
    const rows=z.array(z.object({device:digest,project:id,alias:z.string().regex(/^[\p{L}\p{N} _-]{1,40}$/u),
      until:z.number().int().safe()}).strict()).max(100).parse(JSON.parse(readFileSync(path,'utf8')));
    return new Map(rows.filter(r=>r.device===device&&now<r.until&&r.until-now<=86400000).map(r=>[r.project,r.alias]));
  }catch{return empty}
}
