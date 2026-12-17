/** Development tooling only. Never export this Node/TypeScript module to browser consumers. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript-ast';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const HISTORY = 'packages/connection/contracts/api-history.json';
interface Entry { apiVersion: number; fingerprint: string; files: string[] }

/** Node kinds and semantic leaf text, without trivia, delimiters or source positions. */
export function canonical(source: string): string {
  const file = ts.createSourceFile('contract.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node): unknown => {
    const children: unknown[] = [];
    ts.forEachChild(node, child => { children.push(visit(child)); });
    const text = ts.isIdentifier(node) || ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node) ? node.text : undefined;
    return [node.kind, text ?? null, children];
  };
  return JSON.stringify(visit(file));
}

/** Extract only the public route contract, not business implementation bodies. */
export function extractRoutes(source: string, readable = false) {
  const file = ts.createSourceFile('app.ts', source, ts.ScriptTarget.Latest, true);
  const constants = new Map<string, string>();
  const literal = (node: ts.Node | undefined): string => {
    if (!node) return '';
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) return constants.get(node.text) ?? node.text;
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => literal(span.expression) + span.literal.text).join('');
    return node.getText(file);
  };
  const routes: { method: string; path: string; requests: string[]; statuses: string[] }[] = [];
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isStringLiteralLike(node.initializer)) constants.set(node.name.text, node.initializer.text);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(file) === 'app' && ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all'].includes(node.expression.name.text)) {
      const path = literal(node.arguments[0]);
      if (path.startsWith('/api/')) {
        const requests: string[] = []; const statuses = new Set<string>();
        function contract(child: ts.Node): void {
          if (ts.isCallExpression(child)) {
            const name = child.expression.getText(file);
            if (name === 'readBody' || name === 'parse' || /\.(safeParse|parse)$/.test(name) || /^c\.req\.(query|queries|param)$/.test(name)) requests.push(readable ? child.getText(file).replace(/\s+/g, ' ') : canonical(child.getText(file)));
            if (['c.json', 'c.body', 'c.text', 'c.redirect'].includes(name)) statuses.add(literal(child.arguments[1]) || (name === 'c.redirect' ? '302' : '200'));
          }
          ts.forEachChild(child, contract);
        }
        for (const handler of node.arguments.slice(1)) contract(handler);
        routes.push({ method: node.expression.name.text.toUpperCase(), path, requests, statuses: [...statuses].sort() });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return routes.sort((a, b) => `${a.path}:${a.method}`.localeCompare(`${b.path}:${b.method}`, 'en'));
}
function walk(root: string, path: string): string[] {
  return readdirSync(join(root, path), { withFileTypes: true }).flatMap(entry => {
    const name = `${path}/${entry.name}`;
    return entry.isDirectory() ? walk(root, name) : name.endsWith('.ts') ? [name] : [];
  });
}
export function fingerprint(root: string): Omit<Entry, 'apiVersion'> {
  const files = [...walk(root, 'packages/http/src'), 'apps/server/src/http/schemas.ts', 'apps/server/src/http/api-contract.ts', 'apps/server/src/http/app.ts#routes'].sort();
  const parts = files.map(path => [path, path.endsWith('#routes')
    ? JSON.stringify(extractRoutes(readFileSync(join(root, path.slice(0, -7)), 'utf8')))
    : canonical(readFileSync(join(root, path), 'utf8'))]);
  return { fingerprint: createHash('sha256').update(JSON.stringify(parts)).digest('hex'), files };
}
function history(root: string): Entry[] {
  return existsSync(join(root, HISTORY)) ? JSON.parse(readFileSync(join(root, HISTORY), 'utf8')) as Entry[] : [];
}
function validate(entries: Entry[]): void {
  let previous = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.apiVersion) || entry.apiVersion <= previous || !/^[a-f0-9]{64}$/.test(entry.fingerprint) || !Array.isArray(entry.files)) throw new Error('Invalid API history');
    previous = entry.apiVersion;
  }
}
export function verify(root: string, apiVersion: number): void {
  const entries = history(root); validate(entries);
  const last = entries.at(-1);
  if (!last || last.apiVersion !== apiVersion) throw new Error('API_VERSION must equal latest history version');
  const current = fingerprint(root);
  if (last.fingerprint !== current.fingerprint || JSON.stringify(last.files) !== JSON.stringify(current.files)) throw new Error('API fingerprint changed: increase API_VERSION and run pnpm api:contract --record');
}
export function record(root: string, apiVersion: number): void {
  const entries = history(root); validate(entries);
  if (apiVersion <= (entries.at(-1)?.apiVersion ?? 0)) throw new Error('Cannot overwrite existing API version');
  entries.push({ apiVersion, ...fingerprint(root) }); validate(entries);
  writeFileSync(join(root, HISTORY), JSON.stringify(entries, null, 2) + '\n');
}
export function verifyHistory(root: string, base: string): void {
  // Resolve first: a misspelled/missing ref must not masquerade as the initial baseline.
  execFileSync('git', ['rev-parse', '--verify', `${base}^{commit}`], { cwd: root, stdio: 'pipe' });
  const paths = execFileSync('git', ['ls-tree', '--name-only', base, '--', HISTORY], { cwd: root, encoding: 'utf8' }).trim();
  const before = paths ? JSON.parse(execFileSync('git', ['show', `${base}:${HISTORY}`], { cwd: root, encoding: 'utf8' })) as Entry[] : [];
  const current = history(root); validate(before); validate(current);
  if (JSON.stringify(current.slice(0, before.length)) !== JSON.stringify(before)) throw new Error('API history prefix changed');
}
