import form from '../../survey/form.json' with { type: 'json' };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function bounded(value: unknown, max: number) {
  return typeof value === 'string' && value.length <= max;
}
function validChoice(q: (typeof form.questions)[keyof typeof form.questions], value: unknown) {
  const allowed = (v: unknown) => typeof v === 'string' && Object.hasOwn(q.options, v);
  if (q.type === 'counts') {
    return (
      record(value) &&
      Object.keys(value).length === Object.keys(q.options).length &&
      Object.entries(value).every(([k, n]) => allowed(k) && typeof n === 'string' && form.counts.includes(n)) &&
      Object.values(value).some((n) => n !== '0')
    );
  }
  if (q.type === 'multi')
    return (
      Array.isArray(value) &&
      (!q.required || value.length > 0) &&
      value.every(allowed) &&
      new Set(value).size === value.length &&
      (!value.includes('none') || value.length === 1)
    );
  return allowed(value);
}
export function validate(body: unknown, version = form.version): string[] {
  if (
    !record(body) ||
    body.version !== version ||
    (version >= 2 && body.consent !== true) ||
    !record(body.answers) ||
    Object.keys(body).some(
      (k) =>
        !(version >= 2 && k === 'consent') && !['version', 'answers', 'email', 'website', 'elapsed_ms'].includes(k),
    ) ||
    !bounded(body.website, 256) ||
    typeof body.elapsed_ms !== 'number' ||
    !Number.isSafeInteger(body.elapsed_ms) ||
    body.elapsed_ms < 0
  )
    return ['form'];
  const answers = body.answers;
  const keys = new Set(['message']);
  const errors: string[] = [];
  for (const [id, q] of Object.entries(form.questions)) {
    keys.add(id);
    const value = answers[id];
    if ((q.type === 'multi' || q.required || value !== undefined) && !validChoice(q, value)) errors.push(id);
    if (q.type === 'multi' && Array.isArray(value) && value.includes('other')) {
      const key = id + '_other';
      keys.add(key);
      if (key in answers && !bounded(answers[key], form.otherMax)) errors.push(id);
    }
  }
  if ('message' in answers && !bounded(answers.message, form.messageMax)) errors.push('message');
  if (Object.keys(answers).some((k) => !keys.has(k))) errors.push('answers');
  if (!validEmail(body.email)) errors.push('email');
  return errors;
}
export function validEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim() : '';
  const [user, host] = email.split('@');
  if (
    email.length > 254 ||
    user.length > 64 ||
    !host?.includes('.') ||
    !/^[a-z0-9!#$%&'*+/=?^_{}|~.-]+@[a-z0-9.-]+$/i.test(email) ||
    user.startsWith('.') ||
    user.endsWith('.') ||
    email.includes('..') ||
    host.split('.').some((x) => !x || x.length > 63 || x.startsWith('-') || x.endsWith('-'))
  )
    return false;
  return true;
}
