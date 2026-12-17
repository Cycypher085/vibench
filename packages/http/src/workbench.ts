import type { CategoryType, Open, Project } from './common.ts';
import type { Issue, IssueStatus } from './issues.ts';

export interface IssueGlance {
  category: { name: string; type: Open<CategoryType> };
  question?: { first: string; count: number };
  plan?: { itemId: string; version: number; title: string | null };
  /** The current session's last assistant paragraph, abbreviated. */
  lastText?: { excerpt: string; at: string };
  /** The latest tool call or assistant text in the current session. */
  activity?: { kind: 'tool_call' | 'text'; text: string; at: string };
  dependencies: { number: number; id: string; title: string; status: Open<IssueStatus> }[];
}

export interface WorkbenchCard {
  issue: Issue;
  glance: IssueGlance;
}

export interface WorkbenchList {
  /** In project list order. */
  projects: Project[];
  /** Unended issues, plus issues ended within the last 14 days. Clients choose tabs and sort. */
  cards: WorkbenchCard[];
}
