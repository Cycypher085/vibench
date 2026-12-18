import type { CoordinatorTask, CoordinatorQuestion } from './coordinators.ts';

export interface CoordinatorWorkReport {
  title: string;
  createdAt: string;
  endedAt: string | null;
  asOf: string; // 没结束的画到这里
  workers: {
    name: string;
    role: string | null;
    agent: string;
    open: { from: string; to: string | null }[]; // 关闭后重新打开的有几段
    spans: { from: string; to: string | null; tasks: number[] }[]; // 派活到交回
  }[];
  tasks: {
    n: number;
    title: string;
    createdAt: string;
    moves: { at: string; status: CoordinatorTask['status'] }[];
    assigned: { at: string; worker: string }[];
  }[];
  questions: {
    n: number;
    group: number;
    worker: string | null;
    askedAt: string;
    closedAt: string | null;
    status: CoordinatorQuestion['status'];
  }[];
  artifacts: { n: number; version: number; title: string; worker: string; at: string }[];
  you: { at: string; kind: 'message' | 'answer'; worker: string | null }[];
}

export type CoordinatorWorkReportCommits =
  | { state: 'ready'; commits: ReportCommit[]; elsewhere: number } // elsewhere：别的会话交的次数
  | { state: 'none' } // 没有提交，或者不是 git 仓库
  | { state: 'unavailable'; reason: string }; // 设备离线、Dispatcher 太旧、git 报错

export interface ReportCommit {
  at: string; // 写成的时刻
  worker: string | null; // null 是认不出的，画空心
  tasks: number[];
  code: boolean; // 改了文档以外的文件
  title: string | null; // 只给自己看的版本用；认不出的不给
}

export type ReportSubject = 'coordinator' | `task:${number}` | `role:${string}`;

export interface ReportLabel {
  subject: ReportSubject;
  source: string;
  text: string | null;
  hidden: boolean;
  check: boolean;
  allowed: boolean;
  by: 'agent' | 'user';
  updatedAt: string;
}

export interface ReportRewrite {
  state: 'running' | 'partial' | 'failed';
  asked: number;
  error: string | null;
  startedAt: string;
}

export interface CoordinatorWorkReportLabels {
  labels: ReportLabel[];
  rewrite: ReportRewrite | null;
}

export interface CoordinatorWorkReportResponse extends CoordinatorWorkReportLabels {
  report: CoordinatorWorkReport;
  checkNames: string[];
}

/** PUT /labels and POST /rewrite both return CoordinatorWorkReportLabels. */
export interface CoordinatorWorkReportLabelsInput {
  labels: Pick<ReportLabel, 'subject' | 'text' | 'hidden' | 'allowed'>[];
}
