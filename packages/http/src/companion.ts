/** Paired, single-host mobile profile. IDs are opaque and scoped to the current device. */
export type CompanionTarget = 'assistant' | 'codex';
export type CompanionScope = { target: CompanionTarget; threadId: string; generation: string; requestId: string };
export type CompanionMessage = CompanionScope & { text: string; project?: 'review'|'edit'|'status'; task?: 'draft' | 'review' | 'inquiry' };
export type CompanionAction = CompanionScope & { targetId: string; version: string } & (
    | { kind: 'answer'; answer: string }
    | { kind: 'cancel' }
  );
export type CompanionReceipt = { requestId: string; messageId: string; state: string };
export type CompanionRun = {
  id: string;
  version: string;
  title: string;
  state: string;
  response?: string;
  created: number;
  task: boolean;
};
export type CompanionCall = { id: string; runIds: string[]; started: number; ended?: number; state: string };
export type CompanionModel = {
  id: string;
  source: 'local' | 'cloud';
  availability: 'available' | 'unknown';
  resident: boolean | null;
  calls: CompanionCall[];
  efforts?: string[];
};
export type CompanionView = {
  target: CompanionTarget;
  label: string;
  projectAccess?: boolean;
  edition?: {style:'atlas'|'bloom'|'noir';seed:number};
  threadId: string;
  generation: string;
  observedAt: number;
  revision: string;
  runs: CompanionRun[];
  /** Positive action acknowledgements only, scoped to this pairing and thread generation. */
  confirmedActions?: string[];
  models: CompanionModel[];
  waiting: { id: string; title: string; options: string[] }[];
  assets?: Partial<Record<'poster' | 'film' | 'icon', { size: number; sha256: string }>>;
};
export type CompanionChunk = { data: string; offset: number };
export type CompanionWork = {
  id: string;
  projectId: string;
  title: string;
  state: string;
  updatedAt: string;
  attention: number;
  recap?: string;
};
export type CompanionDesk = {
  projects: { id: string; title: string }[];
  issues: CompanionWork[];
  coordinators: CompanionWork[];
};

/** Read on demand, separately from the frequently refreshed conversation. Never public-cache these. */
export type JournalEntry = {
  id: string; title: string; created: number; kind: 'note'|'guide'; state: 'writing'|'ready'|'partial';
};
export type JournalPlace = {
  name: string; url: string; address?: string; phone?: string; photo?: string; caption?: string; checked?: number;
};
export type CompanionJournal = {
  generation: string;
  editionAt: number;
  news: {section:string; source:string; title:string; url:string; published:number; summary?:string}[];
  entries: JournalEntry[];
  article?: JournalEntry & {body:string; places:JournalPlace[]};
};
