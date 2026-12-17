import type { Item, Session, TurnReport } from './api/types.ts';
import { attentionLabel } from './attention.ts';
import { verdictLabel } from './labels.ts';
import { endsBlock } from './timeline.ts';

export function reportOfBlock(reports: readonly TurnReport[], block: Item[]) {
  const end = block.at(-1);
  return end?.kind === 'turn_end' ? reports.find((report) => report.turnItemId === end.id) : undefined;
}

export function attemptOnBlock(session: Session, block: Item[]) {
  const end = block.at(-1);
  const attempt = session.report;
  if (
    end?.kind === 'turn_end' &&
    attempt?.turnItemId === end.id &&
    (attempt.status === 'failed' || attempt.status === 'reporting')
  )
    return attempt.status;
}

export function lastEndedTurn(blocks: Item[][], numbers: (number | undefined)[]) {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i]!;
    const end = block.at(-1);
    const number = numbers[i];
    if (number !== undefined && end && endsBlock(end)) return { block, number, end };
  }
}

export function partKey(firstId: number, part: 'opening' | 'reply' | 'report') {
  return `${firstId}:${part}`;
}

export function togglePart(opened: ReadonlySet<string>, key: string) {
  const result = new Set(opened);
  if (!result.delete(key)) result.add(key);
  return result;
}

const DEVELOPMENT: Record<string, string> = { done: '做了开发', unfinished: '开发没做完', none: '没做开发' };
const VERDICT_ATTENTION = {
  pass: 'verification_passed',
  fail: 'verification_failed',
  needs_user: 'verification_needs_user',
} as const;

export function turnReportLine(report: TurnReport, sessionId: string, sessions: readonly Session[]) {
  const facts: { label: string; framed: boolean }[] = [];
  const fact = (label: string, framed = true) => facts.push({ label, framed });
  if (report.development) fact(DEVELOPMENT[report.development] ?? report.development, report.development !== 'none');
  if (report.outcome && 'attention' in report.outcome && report.outcome.attention === 'plan') fact('交了 plan');
  if (report.submissions.some((submission) => submission.kind === 'review')) fact('交了 Code Review');
  if (report.outcome && 'merge' in report.outcome && report.outcome.merge === 'done') fact('合并成功');
  if (report.verification === 'done') {
    fact('做了验证');
    if (report.verdict)
      fact(verdictLabel(report.verdict) + (report.verdict === 'needs_user' ? ` ${report.confirmItems.length} 项` : ''));
  } else fact(report.verification === 'none' ? '没做验证' : report.verification, false);
  return { facts, after: followUpLine(report, sessionId, sessions) };
}

function followUpLine(report: TurnReport, sessionId: string, sessions: readonly Session[]): string | null {
  const outcome = report.outcome;
  if (!outcome) return null;
  if ('followUp' in outcome) {
    const kind = outcome.followUp;
    const name = kind === 'verification' ? '验证会话' : kind === 'review' ? 'Code Review' : null;
    if (!name) return `后续：${kind}`;
    const number = sessions.findIndex((next) => next.previousSessionId === sessionId && next.source === kind) + 1;
    return number
      ? `开了${name === 'Code Review' ? ' ' : ''}${name} #${number}`
      : `${report.followUpAt === null ? '即将开' : '没有开'}${name === 'Code Review' ? ' ' : ''}${name}`;
  }
  if ('verdict' in outcome) return attentionLabel(VERDICT_ATTENTION[outcome.verdict] ?? outcome.verdict);
  if ('merge' in outcome) {
    if (outcome.merge === 'pending') return '正在核对合并结果';
    if (outcome.merge === 'done') return '合并成功，已完成';
    if (outcome.attention) return attentionLabel(outcome.attention);
    return outcome.merge === 'kept' ? '合并没有完成' : `合并：${outcome.merge}`;
  }
  return outcome.attention === 'plan' ? '交了 plan，等你审阅' : attentionLabel(outcome.attention);
}
