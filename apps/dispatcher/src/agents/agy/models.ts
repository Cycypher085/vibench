// agy's model directory. Its IDs carry the effort at the end (gemini-4-neon-low); Vibench keeps a model and
// an effort apart. Only Gemini models are offered (kb/plans/2026-12-16-agy-integration/device-session.md):
// nothing past this file sees another.
import type { AgentModel } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';

/** In the order they are shown. */
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const EFFORT_SUFFIX = /-(low|medium|high|xhigh)$/;

export interface NativeModel {
  id: string;
  name: string;
}

export interface ModelChoice {
  /** What agy is given. */
  id: string;
  model: string;
  effort: string | null;
}

const offered = (id: string) => id.startsWith('gemini-');

/** gemini-pro-orchestrator-neon ends in no effort: it is a model without any. */
function split(id: string): { model: string; effort: string | null } {
  const effort = EFFORT_SUFFIX.exec(id)?.[1] ?? null;
  return { model: effort ? id.slice(0, -effort.length - 1) : id, effort };
}

/** `agy models`: a line `ID<TAB>name` for each, among lines for people. */
export function parseModels(stdout: string): NativeModel[] {
  return stdout.split('\n').flatMap((line) => {
    const [, id, name] = /^([^\s]+)\t(.+)$/.exec(line.trimEnd()) ?? [];
    return id && name ? [{ id, name: name.trim() }] : [];
  });
}

/**
 * The models as agent.inspect answers them. agy lists the default model first, and the default effort of a
 * model before its others.
 */
export function modelDirectory(native: readonly NativeModel[]): AgentModel[] {
  const families = new Map<string, { name: string; efforts: string[] }>();
  for (const { id, name } of native.filter((entry) => offered(entry.id))) {
    const { model, effort } = split(id);
    const family = families.get(model) ?? { name: effort ? name.replace(/\s*\([^()]*\)$/, '') : name, efforts: [] };
    if (effort) family.efforts.push(effort);
    families.set(model, family);
  }
  return [...families].map(([id, { name, efforts }], at) => ({
    id,
    displayName: name,
    isDefault: at === 0,
    efforts: EFFORTS.filter((effort) => efforts.includes(effort)),
    ...(efforts[0] && { defaultEffort: efforts[0] }),
  }));
}

/**
 * The model a session runs on, from the directory the session came with. Nothing chosen: agy's own default,
 * or the first Gemini when that is another company's (the user may have chosen so in agy).
 */
export function chooseModel(
  available: readonly string[],
  current: string | undefined,
  { model, effort }: { model?: string; effort?: string },
): ModelChoice {
  const ids = available.filter(offered);
  const choice = (id: string): ModelChoice => ({ id, ...split(id) });
  if (model === undefined) {
    const id = current !== undefined && ids.includes(current) ? current : ids[0];
    if (id === undefined) throw new CommandError('model_unavailable', 'agy offers no Gemini model');
    return choice(id);
  }
  const family = ids.filter((id) => split(id).model === model);
  if (effort !== undefined) {
    const id = `${model}-${effort}`;
    if (family.includes(id)) return choice(id);
    if (family.length) throw new CommandError('effort_unsupported', `agy ${model} does not support effort ${effort}`);
  } else {
    if (current !== undefined && family.includes(current)) return choice(current);
    if (family[0] !== undefined) return choice(family[0]);
  }
  throw new CommandError('model_unavailable', `agy model is unavailable: ${model}`);
}
