// Survey answers as readable rows. Email is omitted unless explicitly requested.

export interface AnswerRow {
  id: number;
  created_at: string; // D1 CURRENT_TIMESTAMP, already UTC
  form_version: number;
  answers: string; // JSON text
  suspect: number;
  email?: string;
}
export interface ExportForm {
  questions: Record<string, { title: string; type: string; options: Record<string, string> }>;
}
export interface Tab {
  name: string;
  rows: string[][];
}

export const ANSWERS_TAB = '答卷';
export const OPTIONS_TAB = '选项';
// tools and orchestration are optional since v4: an empty array and the legacy ["none"] mean the same.
const NEVER = '都没用过';
const NEVER_QUESTIONS = ['tools', 'orchestration'];

// Same control-character set as `describe` in answers.ts: everything but the line feed.
const CONTROL = /[\x00-\x09\x0b-\x1f\x7f-\x9f]/g;
const FORMULA = /^[=+\-@\t\r]/;

// Every cell goes through here. A leading quote keeps a spreadsheet or CSV reader from running text as a formula.
export function cell(value: unknown) {
  const text = String(value ?? '').replace(CONTROL, '');
  return FORMULA.test(text) ? "'" + text : text;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function parse(text: string) {
  const value: unknown = JSON.parse(text);
  return record(value) ? value : {};
}

// One chosen option: its text, and the number of machines for a counts question.
interface Choice {
  label: string;
  count: string;
}

function choices(id: string, q: ExportForm['questions'][string], value: unknown): Choice[] | undefined {
  if (value === undefined || value === null) return;
  const name = (key: unknown) => q.options[String(key)] ?? String(key);
  if (q.type === 'counts')
    return record(value)
      ? Object.entries(value)
          .filter(([, n]) => String(n) !== '0')
          .map(([key, n]) => ({ label: name(key), count: String(n) }))
      : [];
  const list = [value].flat();
  if (NEVER_QUESTIONS.includes(id) && (list.length === 0 || (list.length === 1 && list[0] === 'none')))
    return [{ label: NEVER, count: '' }];
  return list.map((key) => ({ label: name(key), count: '' }));
}

const joined = (list: Choice[], counts: boolean) =>
  list.map((c) => (counts ? c.label + ' × ' + c.count : c.label)).join('、');

export function exportTabs(rows: AnswerRow[], form: ExportForm, options?: { email?: boolean }): Tab[] {
  const questions = Object.entries(form.questions);
  const withOther = questions.filter(([, q]) => q.type === 'multi' && 'other' in q.options);
  const answers: string[][] = [
    [
      '编号',
      '提交时间（UTC）',
      '问卷版本',
      '是否可疑',
      ...questions.map(([, q]) => q.title),
      ...withOther.map(([, q]) => q.title + '（其他）'),
      '留言',
      ...(options?.email ? ['邮箱'] : []),
    ],
  ];
  const optionRows: string[][] = [['编号', '问卷版本', '题目', '选项', '台数']];
  for (const row of rows) {
    const data = parse(row.answers);
    const id = String(row.id);
    const version = String(row.form_version);
    const picked = questions.map(([key, q]) => choices(key, q, data[key]));
    answers.push(
      [
        id,
        row.created_at,
        version,
        row.suspect ? '是' : '否',
        ...picked.map((list, i) => (list ? joined(list, questions[i][1].type === 'counts') : '')),
        ...withOther.map(([key]) => (typeof data[key + '_other'] === 'string' ? (data[key + '_other'] as string) : '')),
        typeof data.message === 'string' ? data.message : '',
        ...(options?.email ? [row.email ?? ''] : []),
      ].map(cell),
    );
    picked.forEach((list, i) => {
      for (const c of list ?? []) optionRows.push([id, version, questions[i][1].title, c.label, c.count].map(cell));
    });
  }
  return [
    { name: ANSWERS_TAB, rows: answers },
    { name: OPTIONS_TAB, rows: optionRows },
  ];
}

// RFC 4180. A BOM first so that Excel and Numbers read the UTF-8 Chinese text correctly.
export function toCSV(rows: string[][]) {
  const quote = (s: string) => (/[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s);
  return '﻿' + rows.map((r) => r.map(quote).join(',') + '\r\n').join('');
}
