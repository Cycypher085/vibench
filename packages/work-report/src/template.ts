import { serializePublicReport, type InternalReport, type PublicReport } from './public.ts';

/** Where the built template is served, on the local and the hosted page alike. */
export const TEMPLATE_PATH = '/export/work-report.html';
/** The placeholder the public data replaces, once, inside a JSON script element. */
export const DATA_MARK = '__VIBENCH_PUBLIC_REPORT__';
/** The id of that script element. */
export const DATA_ID = 'vibench-report';

/** The template with the public data in it. A file without the placeholder is not the template (a page fallback answering instead). */
export function fillTemplate(template: string, report: PublicReport | InternalReport) {
  const at = template.indexOf(DATA_MARK);
  if (at < 0 || template.indexOf(DATA_MARK, at + 1) >= 0) throw new Error('导出网页的模板不对，请刷新页面再试');
  return template.slice(0, at) + serializePublicReport(report) + template.slice(at + DATA_MARK.length);
}
