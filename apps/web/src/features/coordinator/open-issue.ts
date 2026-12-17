import { createContext } from 'react';

export type OpenIssue = (n: number, opener: HTMLElement, comment?: { worker: string | null; text: string }) => void;

export const OpenIssueDialog = createContext<OpenIssue | null>(null);

export const IssueProject = createContext<string | undefined>(undefined);
