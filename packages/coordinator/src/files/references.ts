// Best-effort static references for submit_artifact. Never load a URL or run page scripts.
type Add = (url: string) => void;

function css(text: string, add: Add) {
  const targets = /\/\*[\s\S]*?\*\/|(?:url\(\s*|@import\s*(?=["']))(?:"([^"]*)"|'([^']*)'|([^\s)'";]+))/gi;
  for (const [, double, single, bare] of text.matchAll(targets)) {
    const url = double ?? single ?? bare;
    if (url) add(url);
  }
}

function attributes(tag: string, add: Add) {
  const attrs = /\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const [, name, double, single, bare] of tag.matchAll(attrs)) {
    const value = double ?? single ?? bare;
    switch (name!.toLowerCase()) {
      case 'src':
      case 'href':
      case 'poster':
        add(value!);
        break;
      case 'style':
        css(value!, add);
        break;
      case 'srcset':
        // A comma inside a URL (especially data:) is not a candidate separator.
        for (const [candidate] of value!.matchAll(/[^\s,]\S*,(?=\s|$)|[^\s,]\S*(?:\s+[^,]*)?/g)) {
          add(candidate.split(/\s/, 1)[0]!.replace(/,+$/, ''));
        }
    }
  }
}

function markup(text: string, markdown: boolean, add: Add) {
  const tokens = /<!--[\s\S]*?-->|<([a-z][\w:-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
  let start = 0;
  for (let match; (match = tokens.exec(text)); ) {
    // An angle-bracketed Markdown destination can look like an opening tag.
    if (markdown && /(?:\]\(|\]:)\s*$/.test(text.slice(start, match.index))) continue;
    if (markdown) links(text.slice(start, match.index), add);
    start = tokens.lastIndex;
    if (!match[1]) continue;
    attributes(match[0], add);
    const tag = match[1].toLowerCase();
    if (tag !== 'style' && tag !== 'script') continue;
    const close = new RegExp('</' + tag + '\\s*>', 'ig');
    close.lastIndex = start;
    const end = close.exec(text);
    if (tag === 'style') css(text.slice(start, end?.index), add);
    if (!end) return;
    start = tokens.lastIndex = close.lastIndex;
  }
  if (markdown) links(text.slice(start), add);
}

function links(text: string, add: Add) {
  const destinations = /(?:\]\(\s*|^[ \t]*\[[^\]\n]+\]:\s*)(?:<([^>\n]+)>|((?:[^\s()<>]|\([^()\n]*\))+))/gm;
  for (const [, angle, bare] of text.matchAll(destinations)) add((angle ?? bare)!);
}

export function localReferences(name: string, text: string): string[] {
  const paths = new Set<string>();
  const add = (url: string) => {
    const raw = url.trim().split(/[?#]/, 1)[0]!;
    if (!raw || /^(?:[a-z][\w+.-]*:|[\\/])/i.test(raw)) return;
    // Forgiving percent decoding, preserving literal plus signs and ampersands.
    const path = raw.includes('%')
      ? new URLSearchParams('p=' + raw.replaceAll('+', '%2B').replaceAll('&', '%26')).get('p')!
      : raw;
    if (!/^(?:[a-z][\w+.-]*:|[\\/]|~\/)/i.test(path) && !path.includes('\0')) paths.add(path);
  };
  if (/\.css$/i.test(name)) css(text, add);
  else if (/\.html?$/i.test(name)) markup(text, false, add);
  else if (/\.(md|markdown)$/i.test(name)) {
    // Examples in reports often contain literal image syntax and HTML.
    const prose = text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$|`[^`\n]*`/gm, ' ');
    markup(prose, true, add);
  }
  return [...paths];
}
