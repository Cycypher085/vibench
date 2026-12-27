export type Tab = 'assistant' | 'codex' | 'desk' | 'device';
export type Theme = { v: 1; colour: 'iris' | 'jade' | 'rose'; density: 'airy' | 'compact'; motion: 'auto' | 'still' };
export function settings(input: string): Theme {
  const base: Theme = { v: 1, colour: 'iris', density: 'compact', motion: 'auto' };
  try {
    const { v, colour, density, motion } = JSON.parse(input);
    if (
      v === 1 &&
      ['iris', 'jade', 'rose'].includes(colour) &&
      ['compact', 'airy'].includes(density) &&
      ['auto', 'still'].includes(motion)
    )
      return { v, colour, density, motion };
  } catch {}
  return base;
}
export function choose(search: string, stored: string | null): Tab {
  const q = new URLSearchParams(search);
  if (q.has('question')) return 'assistant';
  if (q.get('target') === 'codex') return 'codex';
  return stored === 'codex' || stored === 'device' || stored === 'desk' ? stored : 'assistant';
}
export const scopeKey = (host: string, tab: string, generation: string, kind: string) =>
  ['console.v1', host, tab, generation, kind].join('/');
export const canWrite = (observed: number, now: number, stale: boolean, pending: boolean) =>
  observed > 0 && now - observed < 30000 && !stale && !pending;
const fallback = new Map<string, string>();
// Safari may allow reading the previous value but refuse a write (e.g. quota).
// In that case only, keep the latest edit, including an explicit deletion, authoritative.
const overrides = new Set<string>();
export function read(key: string, local = false) {
  if (overrides.has(key)) return fallback.get(key) ?? '';
  try {
    return (local ? localStorage : sessionStorage).getItem(key) ?? fallback.get(key) ?? '';
  } catch {
    return fallback.get(key) ?? '';
  }
}
export function save(key: string, value: string, local = false) {
  fallback.set(key, value);
  try {
    const store = local ? localStorage : sessionStorage;
    if (value) store.setItem(key, value);
    else store.removeItem(key);
    overrides.delete(key);
  } catch {
    overrides.add(key);
  }
}

/** The pairing may be forgotten in another tab. Keep only device-wide preferences. */
export function clearConsole() {
  const privateKey = (key: string) => key.startsWith('console.v1/');
  const keys = new Set([...fallback.keys(), ...overrides]);
  try {
    for (let i = 0; i < sessionStorage.length; i++) keys.add(sessionStorage.key(i) ?? '');
  } catch { /* Also clear the in-memory console when storage is unavailable. */ }
  for (const key of keys) {
    if (!privateKey(key)) continue;
    save(key, '');
    fallback.delete(key);
  }
}

// A sent task and a sent message each have their own draft. A later edit
// survives reconciliation. An action has no run of its own and must not be guessed.
export function reconcileDraft(
  id: string,
  rows: readonly { id: string; title: string; task: boolean }[],
  messageKey: string | null,
  taskKey: string,
) {
  const match = id && rows.find((item) => item.id === id);
  if (!match) return;
  const field = match.task ? taskKey : messageKey;
  if (field === null) return { task: false, unchanged: false };
  const unchanged = read(field) === match.title;
  if (unchanged) save(field, '');
  return { task: match.task, unchanged };
}

// Both version recovery and the shell must defer to an unresolved local write.
export function consoleSettled() {
  const keys=new Set(fallback.keys());
  try{
    if(typeof sessionStorage!=='undefined')for(let i=0;i<sessionStorage.length;i++)keys.add(sessionStorage.key(i)??'');
  }catch{ /* in-memory drafts still take precedence */ }
  for(const k of keys){
    if(!k.startsWith('console.v1/')||!/(?:\/(?:pending|outbox|message|task|note|answer\.[^/]+))$/.test(k))continue;
    const value=read(k);
    if(value && !(k.endsWith('/outbox')&&value==='[]'))return false;
  }
  return true;
}
