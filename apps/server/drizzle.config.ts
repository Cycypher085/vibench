import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  // Each package defines its own tables (K23). List the files together so drizzle-kit sees each table once.
  schema: ['./src/db/schema.ts', '../../packages/sessions/src/remote/schema.ts', '../../packages/coordinator/src/schema.ts'],
  out: './drizzle',
});
