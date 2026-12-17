// Q1, types: do both drizzle databases fit the package's SessionsDb without a cast?
import { Database } from 'bun:sqlite';
import { DatabaseSync } from 'node:sqlite';
import { drizzle as bunDrizzle } from '../../../../packages/sessions/node_modules/drizzle-orm/bun-sqlite/index.js';
import { drizzle as nodeDrizzle } from '../../../../packages/sessions/node_modules/drizzle-orm/node-sqlite/index.js';
import type { SessionsDb } from '../../../../packages/sessions/src/index.ts';

export const onBun: SessionsDb = bunDrizzle({ client: new Database(':memory:') });
export const onNode: SessionsDb = nodeDrizzle({ client: new DatabaseSync(':memory:') });
