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

export interface CoordinatorWorkReportExport {
  internal: boolean; // true 是带内部标题的完整版
  title: string; // 公开版是公开的报告标题，没确认过是「工作报告」；完整版是 Coordinator 的标题
  fileBase: string; // 文件名用的那一段；完整版以「（含内部标题）」结尾
  html: string | null; // 填好数据的单文件网页
  summary: {
    // 和图上的数字同一份，没有任何标题
    from: string;
    to: string; // 作者当地的起止时刻
    workMinutes: number;
    workers: number;
    peakWorking: number;
    tasks: number;
    tasksDone: number;
    messages: number;
    answerSubmissions: number;
    questionsAnswered: number;
    commits: number | null;
    codeCommits: number | null;
    unknownCommits: number | null;
  };
  titles: {
    // 按任务数。完整版是 null：它不看确认记录
    tasks: number;
    released: number;
    unconfirmed: number; // 可以放出，但用户没确认过
    pending: number; // 要用户看一眼
    missing: number; // 没有改写出来
    hidden: number; // 用户隐藏了
  } | null;
  commits: { state: 'ready' | 'none' } | { state: 'unavailable'; reason: string };
  reviewUrl: string | null; // 「准备公开」页；Server 不知道自己的网页地址时是 null
}

export interface ReportLabel {
  confirmedText: string | null;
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

/** PUT and DELETE /confirmed return CoordinatorWorkReportLabels. */
export interface CoordinatorWorkReportConfirmationInput {
  labels: { subject: ReportSubject; text: string }[];
}

/** PUT /labels and POST /rewrite both return CoordinatorWorkReportLabels. */
export interface CoordinatorWorkReportLabelsInput {
  labels: Pick<ReportLabel, 'subject' | 'text' | 'hidden' | 'allowed'>[];
}
