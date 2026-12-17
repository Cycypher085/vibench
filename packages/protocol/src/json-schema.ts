import { z } from 'zod';
import { PROTOCOL_VERSION } from './common.ts';
import { dispatcherMessageSchema, serverMessageSchema } from './messages.ts';

/**
 * The protocol as JSON Schema, for implementations that are not written in TypeScript.
 * Rules that JSON Schema cannot express (see sessions.open) are only checked by the zod schemas.
 */
export function buildJsonSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: `Vibench dispatcher protocol v${PROTOCOL_VERSION}`,
    $defs: {
      DispatcherMessage: withoutDialect(z.toJSONSchema(dispatcherMessageSchema)),
      ServerMessage: withoutDialect(z.toJSONSchema(serverMessageSchema)),
    },
  };
}

function withoutDialect(schema: Record<string, unknown>) {
  const { $schema: _dialect, ...rest } = schema;
  return rest;
}
