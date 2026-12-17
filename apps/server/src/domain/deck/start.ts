import type { Coordinators, CoordinatorTransaction, CreateInput } from '@vibench/coordinator';
import type { DeckStartInput } from '@vibench/http';
import { composeDeckStart } from '@vibench/prompts';
import type { Db, Tx } from '../../db/client.ts';
import { takeAttachments } from '../coordinator-files.ts';
import { deckStartIssues, linkDeckIssues } from './relations.ts';

type Scope = CoordinatorTransaction & { tx: Tx };

// The package uses savepoints. Only the host can tell when the enclosing transaction committed.
export function coordinatorTransaction<T>(db: Db, write: (scope: Scope) => T extends Promise<unknown> ? never : T): T {
  const effects: (() => void)[] = [];
  const { result } = db.transaction((tx) => ({
    result: write({ tx, afterCommit: (effect) => effects.push(effect) }),
  }));
  for (const effect of effects) effect();
  return result;
}

export function startDeck(api: Coordinators, scope: Scope, prepared: CreateInput, input: DeckStartInput, now: Date) {
  const { tx } = scope;
  const refs = deckStartIssues(tx, prepared.hostTag, input.issueIds);
  const title = refs.length === 1 ? refs[0]!.title : undefined;
  const id = api.create({ ...prepared, title }, scope);
  const attachments = takeAttachments(tx, id, prepared.createdBy, input.attachments ?? [], now);
  const { text, prefixEnd, userTextStart } = composeDeckStart(
    refs.map((ref) => ref.number),
    input.text,
  );
  const firstSeq = api.say(id, text, { ...scope, attachments });
  const events = linkDeckIssues(tx, id, refs, { firstSeq, prefixEnd, userTextStart }, api.entry(id, firstSeq)!.at);
  return { id, firstSeq, events };
}
