import form from '../../survey/form.json' with { type: 'json' };
import { validEmail, validate } from './validate.ts';
import { apply, status, type Settings, type Env } from './access.ts';
import { authorizeTrial, isPublic, reserve } from './trial.ts';
import { ack, authenticate, claim } from './sync.ts';
import { configuredTemplate, drain } from './mail.ts';

const max = 8192;

async function route(request: Request, env: Env, settings: Settings) {
  const { pathname: path, search } = new URL(request.url);
  const sync = path === '/access/claim' || path === '/access/ack';
  if (!sync && path !== '/survey/submit' && path !== '/survey/resend') return status(404);
  if (request.method !== 'POST') return status(405);
  if (search) return status(400);
  if (!sync) {
    if (request.headers.get('origin') !== new URL(request.url).origin) return status(403);
    const key = request.headers.get('cf-connecting-ip') || 'local';
    if (!(await env.LIMIT.limit({ key })).success) return status(429);
  }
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

  const raw = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(0, size));
  if (sync) {
    const error = await authenticate(env, request, path, raw, settings.now());
    if (error) return error;
  }
  const data = JSON.parse(raw);
  if (sync) {
    if (data?.version !== 1) return status(400);
    if (path === '/access/ack') return ack(env, data, settings);
    return Object.keys(data).length === 1 ? claim(env, settings) : status(400);
  }
  const resend = path === '/survey/resend';
  if (resend) {
    if (!validEmail(data?.email) || Object.keys(data).length !== 1) return status(400);
  } else {
    const fields = validate(data, settings.version);
    if (fields.length) return Response.json({ fields }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  try {
    if (!(await isPublic(env))) {
      const trial = await authorizeTrial(env, settings, request.headers.get('authorization') ?? '', data.email);
      if (!trial || resend || data.website || data.elapsed_ms < 3000) return status(403);
      return await reserve(env, settings, trial, data);
    }
  } catch {
    return status(403);
  }
  return apply(env, settings, data.email.trim(), resend ? undefined : data);
}

export function createWorker(settings: Settings) {
  return {
    async fetch(request: Request, env: Env) {
      try {
        return await route(request, env, settings);
      } catch (error) {
        return status(error instanceof SyntaxError ? 400 : 500);
      }
    },
    async scheduled(_event: unknown, env: Env) {
      try {
        await drain(env, settings);
      } catch {
        throw Error('mail maintenance failed');
      }
    },
  };
}

export default createWorker({
  version: form.version,
  now: Date.now,
  send: (url, init) => fetch(url, init),
  template: configuredTemplate((form as { mail?: Parameters<typeof configuredTemplate>[0] }).mail),
});
