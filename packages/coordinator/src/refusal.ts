import type { WorkRefusal } from '@vibench/prompts';
export class WorkRuleError extends Error {
  readonly reason: WorkRefusal;
  constructor(reason: WorkRefusal) {
    super(reason.kind);
    this.reason = reason;
  }
}
export function refuse(reason: WorkRefusal): never {
  throw new WorkRuleError(reason);
}
