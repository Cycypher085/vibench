import { defineConfig } from 'drizzle-kit';

// The device store's migrations (kb/plans/2026-12-07-runtime-layering/sessions-on-device.md「数据变动」): the
// package's four tables and the device's own. The server's are generated in apps/server from ../schema.ts
// alone. After `pnpm db:generate`, add the triggers a migration needs by hand (src/device/schema.ts) and run
// `pnpm gen:migrations`, which writes src/device/migrations.ts from drizzle/.
export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/schema.ts', './src/device/schema.ts'],
  out: './drizzle',
});
