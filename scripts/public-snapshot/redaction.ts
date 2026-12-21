// Pin both blobs for each exception. Do not copy private identifiers into this file.
function siteVersion(text: string) {
  return text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/, '站点版本-01');
}

export function anonymizeSessions(content: string) {
  const coordinators = new Map<string, string>();
  const sessions = new Map<string, string>();
  return content.replace(/\b(crd|as)_[A-Z0-9]{26}\b/g, (id, kind) => {
    const labels = kind === 'crd' ? coordinators : sessions;
    const prefix = kind === 'crd' ? 'Coordinator' : '会话';
    const label = labels.get(id) ?? prefix + '-' + String(labels.size + 1).padStart(2, '0');
    labels.set(id, label);
    return label;
  });
}

export const redaction = {
  source: '270b8d6933366230547b2edcacc8f57033668062',
  files: [
    {
      path: 'kb/next-up.md',
      original: 'd13d65e42db5152de4099f559042d5268879dc68',
      replacement: '9af024116bc068d5a8c612d815c44092885a68de',
      transform: (text: string) => redactLine(text, 11, 70, 4),
      note: '第 11 行设备名替换为验收机',
    },
    {
      path: 'kb/reviews/coordinator/2026-12-18-vibench-router-briefs.md',
      original: '4adc4b36ef5bf3160eb1a9534752adb2f756f539',
      replacement: 'f9bd509039e27cd6f45efbbe4b6972872c542984',
      transform: anonymizeSessions,
      note: '按首次出现顺序分别编号 3 个 Coordinator 和 2 个会话',
    },
    {
      path: 'kb/plans/2026-12-18-docs-site/index.md',
      original: 'fb075fb3cc2518839c8b2479b3a6fe0da2b291c2',
      replacement: 'afc15a994561377de6a45cc4b11cd59bf30e4b84',
      transform: siteVersion,
      note: '新增部署标识替换为站点版本-01',
    },
    {
      path: 'landing-design/AGENTS.md',
      original: 'c93c8ca56faff67d197cd4ff162025f7ea245931',
      replacement: '394c5cb5bafbaed5161238f4ae0cbca477de237c',
      transform: siteVersion,
      note: '同一部署标识替换为站点版本-01',
    },
  ],
} as const;

export function redactLine(content: string, line: number, offset: number, length: number) {
  const lines = content.split('\n');
  const row = lines[line - 1];
  if (!row || offset < 0 || length < 1 || offset + length > row.length) throw Error('脱敏位置不符');
  lines[line - 1] = row.slice(0, offset) + '验收机' + row.slice(offset + length);
  return lines.join('\n');
}
