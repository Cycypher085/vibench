import { validate } from './validate.ts';

interface Env {
  DB: { prepare(sql: string): { bind(...args: (string | number)[]): { run(): Promise<unknown> } } };
  LIMIT: { limit(input: { key: string }): Promise<{ success: boolean }> };
}
const status = (code: number) => new Response(null, { status: code });
const max = 8192;
async function submit(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname !== '/survey/submit') return status(404);
  if (request.method !== 'POST') return status(405);
  if (request.headers.get('origin') !== url.origin) return status(403);
  const key = request.headers.get('cf-connecting-ip') || 'local';
  if (!(await env.LIMIT.limit({ key })).success) return status(429);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return status(415);
  if (Number(request.headers.get('content-length')) > max) return status(413);
  const bytes = new Uint8Array(max);
  let size = 0;
  if (request.body)
    for await (const chunk of request.body) {
      if (size + chunk.length > max) return status(413);
      bytes.set(chunk, size);
      size += chunk.length;
    }
  const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
  const fields = validate(data);
  if (fields.length) return Response.json({ fields }, { status: 400 });
  await env.DB.prepare('INSERT INTO answers(form_version,email,answers,suspect) VALUES (?,?,?,?)')
    .bind(
      data.version,
      data.email.trim(),
      JSON.stringify(data.answers),
      Number(!!data.website || data.elapsed_ms < 3000),
    )
    .run();
  return status(204);
}
export default {
  async fetch(request: Request, env: Env) {
    try {
      return await submit(request, env);
    } catch (error) {
      return status(error instanceof SyntaxError ? 400 : 500);
    }
  },
};
