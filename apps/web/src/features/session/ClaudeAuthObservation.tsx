import { FaultBox } from '@/components/signals.tsx';
import { AUTH_MISMATCH, authSourceLabel } from '@/lib/claude-provider.ts';

export function ClaudeAuthObservation({
  authSource,
  authMismatch,
}: {
  authSource: string | null;
  authMismatch: boolean;
}) {
  if (!authMismatch) return null;
  const source = authSource ? `实际认证来源：${authSourceLabel(authSource)}` : null;
  return <FaultBox title={AUTH_MISMATCH}>{source}</FaultBox>;
}
