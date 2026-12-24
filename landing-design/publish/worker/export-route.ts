import form from '../../survey/form.json' with { type: 'json' };
import { digest, type Env, type Settings } from './access.ts';
import { exportTabs, type AnswerRow } from './export.ts';

// v6 allowed sheet sync but promised to keep addresses out of the sheet.
export const MIN_EXPORT_VERSION = 6;
export const MIN_EMAIL_VERSION = 7;

type ExportEnv = Env & { EXPORT_TOKEN_HASH?: string };

function same(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The Worker keeps only the SHA-256 of the token. Without the secret, or with any other
// token, the route answers like a path that does not exist. The caller is a script, not a
// browser, and the token already gates it, so there is no origin check and no per-address limit.
export async function authorizeExport(env: ExportEnv, request: Request) {
  const header = request.headers.get('authorization') ?? '';
  if (!/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  const stored = env.EXPORT_TOKEN_HASH ?? '';
  return /^[a-f0-9]{64}$/.test(stored) && same(await digest(header.slice(7)), stored);
}

// Gate addresses in SQL. Never select digests, member or delivery data.
export async function exportAnswers(env: ExportEnv, settings: Settings) {
  const { results } = await env.DB.prepare(
    "SELECT id,created_at,form_version,answers,suspect,CASE WHEN form_version>=? THEN email ELSE '' END AS email FROM answers WHERE form_version>=? ORDER BY id",
  )
    .bind(MIN_EMAIL_VERSION, MIN_EXPORT_VERSION)
    .run();
  return Response.json(
    {
      version: 1,
      generatedAt: new Date(settings.now()).toISOString(),
      tabs: exportTabs(results as unknown as AnswerRow[], form, { email: true }),
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
