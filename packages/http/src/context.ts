export interface ContextSession {
  id: string;
  name: string;
  router: boolean;
  n: number;
  archived: boolean;
  start: string;
  end: string | null;
  device: string;
  agent: string;
  model: string | null;
  observed: string | null;
}
export interface ContextDirectory {
  title: string;
  at: string;
  sessions: ContextSession[];
}
export type ContextBrief = { state: 'confirmed'; end: number } | { state: 'none' | 'unknown' };
export interface ContextRow {
  key: string;
  sid: string;
  at: string;
  turn: number | null;
  inferred?: boolean;
  kind: 'call' | 'result' | 'text' | 'event' | 'input' | 'compact' | 'clear' | 'system' | 'retry';
  source: 'native' | 'copy' | 'launch' | 'thread' | 'attempt';
  text: string;
  length: number;
  toolId?: string;
  tool?: string;
  failed?: boolean;
  omitted?: boolean;
  state?: string;
  pair?: string;
  preview?: string;
  candidates?: string[];
  evidence?: string;
  hits?: number[];
}
export interface ContextPage {
  rows: ContextRow[];
  first?: ContextRow;
  brief?: ContextBrief;
  before?: string;
  after?: string;
  availability: 'available' | 'offline' | 'timeout' | 'missing' | 'expired' | 'empty' | 'unavailable';
}
export interface ContextRecord {
  row: ContextRow;
  next?: number;
}
export interface ContextSearch {
  sid: string;
  query: string;
  before?: string;
  briefOnly?: boolean;
}
