import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { relayWireSchema } from '../src/relay.ts';
writeFileSync(new URL('../schema/relay.schema.json', import.meta.url), JSON.stringify(z.toJSONSchema(relayWireSchema), null, 2) + '\n');
