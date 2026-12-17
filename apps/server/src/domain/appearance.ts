import type { Appearance, AppearanceSettings } from '@vibench/http';
import { eq } from 'drizzle-orm';
import type { WebEventBus } from '../bus.ts';
import type { Db } from '../db/client.ts';
import { appearanceSettings } from '../db/schema.ts';

/**
 * The account's colours and reason categories (外观设置), one row per user. The row holds only the
 * differences from the default; what they mean is the web's. No row is the signal scheme unchanged.
 */
export class AppearanceSettingsService {
  private readonly db: Db;
  private readonly now: () => Date;
  private readonly bus: WebEventBus;

  constructor(db: Db, now: () => Date, bus: WebEventBus) {
    this.db = db;
    this.now = now;
    this.bus = bus;
  }

  get(userId: string): Appearance {
    const row = this.db.select().from(appearanceSettings).where(eq(appearanceSettings.userId, userId)).get();
    return {
      settings: row ? row.settings : { preset: 'signal', colors: {}, reasons: {} },
      customized: row !== undefined,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  /** Saved as given, replacing the row; null drops it, back to the default. Every save is pushed. */
  save(userId: string, settings: AppearanceSettings | null): Appearance {
    if (settings === null) {
      this.db.delete(appearanceSettings).where(eq(appearanceSettings.userId, userId)).run();
    } else {
      const values = { settings, updatedAt: this.now().toISOString() };
      this.db
        .insert(appearanceSettings)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: appearanceSettings.userId, set: values })
        .run();
    }
    const appearance = this.get(userId);
    this.bus.publish([{ type: 'appearance.updated', appearance }]);
    return appearance;
  }
}
