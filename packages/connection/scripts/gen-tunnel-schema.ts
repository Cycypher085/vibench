import {writeFileSync} from 'node:fs';
import {z} from 'zod';
import {tunnelMetadataSchema} from '../src/tunnel.ts';
writeFileSync(new URL('../schema/tunnel.schema.json',import.meta.url),JSON.stringify(z.toJSONSchema(tunnelMetadataSchema),null,2)+'\n');
