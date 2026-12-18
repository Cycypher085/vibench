type Rule = { pattern: string; reason: string; line: number };

export function parseRules(text: string) {
  const rules: Rule[] = [];
  let comments: string[] = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const pattern = raw.trim();
    if (!pattern) continue;
    if (pattern.startsWith('#')) {
      comments.push(pattern.slice(1).trim());
      continue;
    }
    const reason = comments.join(' ').trim();
    if (!reason || /^[!/]/.test(pattern) || pattern.includes('..')) {
      throw new Error('排除规则第 ' + (i + 1) + ' 行缺少原因或路径无效');
    }
    rules.push({ pattern, reason, line: i + 1 });
    comments = [];
  }
  return rules;
}

// 只解释 * 和 **，点文件和 Git 路径中的 []、? 等按字面处理。
function glob(pattern: string) {
  const parts = pattern.split('/');
  if (parts.at(-1) === '') parts[parts.length - 1] = '**';
  const regex = parts
    .map((part, i) => {
      const last = i === parts.length - 1;
      if (part === '**') return last ? '.*' : '(?:[^/]+/)*';
      return (
        part
          .split('*')
          .map((s) => RegExp.escape(s))
          .join('[^/]*') + (last ? '' : '/')
      );
    })
    .join('');
  return new RegExp('^' + regex + '$', 's');
}

export function match(rules: Rule[], paths: string[]) {
  return rules.map((rule) => {
    const regex = glob(rule.pattern);
    const hits = paths.filter((path) => regex.test(path));
    if (!hits.length) throw new Error('排除规则第 ' + rule.line + ' 行没有匹配文件：' + rule.pattern);
    return { ...rule, paths: hits };
  });
}
