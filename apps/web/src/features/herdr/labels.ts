import type { HerdrStatusValue } from '@vibench/http';

// Display names are documented in kb/docs/glossary.md; update both together.
export const HERDR_STATUS: Record<HerdrStatusValue, string> = {
  blocked: '在等你',
  done: '已完成',
  working: '工作中',
  idle: '空闲',
  unknown: '未知',
};

export function kindLabel(kind: string): string {
  return ({ claude: 'Claude', codex: 'Codex' } as Record<string, string>)[kind] ?? kind;
}

export function unavailableReason(reason: string | null | undefined): string {
  const reasons: Record<string, string> = {
    not_installed: '没装 herdr',
    not_running: 'herdr 没在运行',
    unsupported: 'herdr 缺少需要的能力',
    error: 'herdr 连接出错',
  };
  return reasons[reason ?? ''] ?? reason ?? 'herdr 不可用';
}
