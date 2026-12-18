// The exported web page's template (kb/plans/2026-12-17-work-report「8. 导出的是什么」): one HTML file with
// the replay's script and styles inlined, built next to the Web (build/work-report-template.ts) and served
// at TEMPLATE_PATH. Exporting puts the public data where DATA_MARK is. Relative imports only: the build
// config reads this file too.
import { DATA_ID, DATA_MARK } from '../../../../../../packages/work-report/src/template.ts';

/**
 * Nothing leaves the file: no request of any kind (no font, no image, no beacon), scripts and styles only
 * those inlined, images only drawn from data.
 */
export const EXPORT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The page around the inlined script and styles. `</script` in the script is written `<\/script`. */
export function templatePage(script: string, css: string, licenses: string) {
  const code = script.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const notice = licenses.replace(/--/g, '- -');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}">
<meta name="referrer" content="no-referrer">
<title>工作报告</title>
<style>${css.replace(/<\/(style)/gi, '<\\/$1')}</style>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="${DATA_ID}">${DATA_MARK}</script>
<script>${code}</script>
<!--
${notice}
-->
</body>
</html>
`;
}
