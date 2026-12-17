import { eq, isNull, sql } from 'drizzle-orm';
import type { SessionsDb } from '../host.ts';
import { asMeta, asSync } from './schema.ts';

/**
 * The boot mark (sessions-on-device.md「连上时的对账」, D25): right after the store is opened and migrated, before
 * any other write, each session not reconciled since gets its change number of this moment. A session that
 * was not reconciled since an earlier open keeps that open's; one made after this has none. The reconciliation
 * tells by it whether the store went back in time (the server has seen more than the store had at boot).
 */
export function markBoot(db: SessionsDb): void {
  db.update(asSync).set({ bootSeq: sql`${asSync.changeSeq}` }).where(isNull(asSync.bootSeq)).run();
}

/**
 * The store's id (as_meta store_id), made the first time it is asked for: a new store has a new one, which
 * tells the server the sessions it knew on this device are gone from it (question 7).
 */
export function storeIdOf(db: SessionsDb, newUuid: () => string): string {
  db.insert(asMeta).values({ key: 'store_id', value: newUuid() }).onConflictDoNothing().run();
  return db.select().from(asMeta).where(eq(asMeta.key, 'store_id')).get()!.value;
}
