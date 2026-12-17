import type { JsonObject } from '@vibench/protocol';
import type { PermissionDecision } from '@vibench/http';
import { composeReply } from '@vibench/prompts';

/**
 * The user's decision on a tool claude asked to use, as the permission result of the SDK: allowed,
 * the tool runs with the input claude gave it; denied, claude gets the terminal's rejection, with the
 * user's words when they gave a reason (composeReply of @vibench/prompts).
 */
export function composePermission(input: JsonObject, decision: PermissionDecision): JsonObject {
  if (decision.allow) return { behavior: 'allow', updatedInput: input };
  return { behavior: 'deny', message: composeReply({ kind: 'permission_denied', reason: decision.reason }) };
}
