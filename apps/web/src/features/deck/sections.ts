import type { Ref } from 'react';
import type { LinkProps } from 'react-router';
import type { DeckIssueRow, DeckProject, DeckProjectRow } from '@/lib/api/types.ts';
import type { DeckCoordinatorTarget } from './coordinator-link.ts';
export type DeckTag = Pick<DeckIssueRow, 'id' | 'number' | 'title' | 'projectId' | 'projectName' | 'openCoordinators'>;
/** Another Issue named inside one: a dependency, or one its session created. */
export type VisitIssue = (issue: { id: string; number: number }) => void;
export interface ScopeProps {
  scope: string | null;
}
/** The lists beside a Coordinator's work page: in a column 280px wide, with one of them open. */
export interface NarrowList {
  /** The open Coordinator: marked, and pressing its row does nothing. */
  current: string;
  link: (id: string, target?: DeckCoordinatorTarget) => Pick<LinkProps, 'to' | 'state' | 'replace' | 'onAuxClick'>;
}
export interface ExecutionListProps extends ScopeProps {
  narrow?: NarrowList;
}
export interface IssueGroupsProps extends ScopeProps {
  selectedId: string | null;
  onOpen: (id: string) => void;
  onTag: (issue: DeckTag) => void;
  createdId: string | null;
}
export interface IssueDrawerProps extends ScopeProps {
  id: string;
  onOpen: (id: string) => void;
  onClose: () => void;
  onTag: (issue: DeckTag) => void;
}
export interface StartComposerHandle {
  addIssue: (issue: DeckTag) => void;
  focus: () => void;
}
export interface StartComposerProps extends ScopeProps {
  ref?: Ref<StartComposerHandle>;
  projects: DeckProjectRow[] | undefined;
  confirmedProject?: DeckProject;
  /** Without it nothing is noted as an Issue here. */
  onCreated?: (id: string) => void;
  /** The project chosen on opening, while the draft has nothing written for another. */
  initialProjectId?: string;
  /** Takes the user to the new Coordinator; the composer does it without. */
  onStarted?: (id: string) => void;
}
