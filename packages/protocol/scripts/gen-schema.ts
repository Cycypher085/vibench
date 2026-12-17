import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildJsonSchema } from '../src/index.ts';

const target = join(import.meta.dirname, '..', 'schema', 'protocol.schema.json');
writeFileSync(target, JSON.stringify(buildJsonSchema(), null, 2) + '\n');
console.log(`written ${target}`);
