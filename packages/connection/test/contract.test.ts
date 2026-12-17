import { API_ROUTES } from '../../../apps/server/src/http/api-contract.ts';
import { API_VERSION } from '../src/version.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from '@vibench/test-kit';
import {
  canonical,
  fingerprint,
  extractRoutes,
  record,
  verify,
  verifyHistory,
  repositoryRoot,
} from '../src/contract.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'vibench-contract-'));
  dirs.push(root);
  for (const dir of ['packages/http/src', 'packages/connection/contracts', 'apps/server/src/http'])
    mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, 'packages/http/src/a.ts'), 'export interface A { value: string }');
  writeFileSync(join(root, 'apps/server/src/http/schemas.ts'), 'export const body = z.object({ name: z.string() });');
  writeFileSync(join(root, 'apps/server/src/http/api-contract.ts'), 'export const routes = [];');
  writeFileSync(
    join(root, 'apps/server/src/http/app.ts'),
    "app.post('/api/a', async c => c.json(await readBody(c, z.object({ name: z.string() })), 201));",
  );
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'config', 'user.email', 'test@example.test']);
  execFileSync('git', ['-C', root, 'config', 'user.name', 'test']);
  record(root, 1);
  execFileSync('git', ['-C', root, 'add', '.']);
  execFileSync('git', ['-C', root, 'commit', '-qm', 'baseline']);
  return root;
}
describe('契约指纹', () => {
  it('当前 API 与已记录基线一致，历史相对 HEAD 不可改', () => {
    verify(repositoryRoot, API_VERSION);
    verifyHistory(repositoryRoot, 'HEAD');
  });
  it('路由清单与实际注册的路由、请求校验和状态码一致', () => {
    const actual = extractRoutes(readFileSync(join(repositoryRoot, 'apps/server/src/http/app.ts'), 'utf8'));
    const declared = API_ROUTES.map((route) => ({ ...route, requests: route.requests.map(canonical) })).sort((a, b) =>
      `${a.path}:${a.method}`.localeCompare(`${b.path}:${b.method}`, 'en'),
    );
    expect(declared).toEqual(actual);
  });
  it('AST 忽略注释、空白、分号及引号风格', () => {
    expect(canonical('export interface A { value: string; } // comment')).toBe(
      canonical('export interface A{value:string}'),
    );
    expect(canonical("const a = 'hi';")).toBe(canonical('const a="hi"'));
  });
  it('正则、bigint 与模板字面量的内容变化必须影响指纹', () => {
    for (const [before, after] of [
      ['z.string().regex(/a/i)', 'z.string().regex(/b/i)'],
      ['type A = 1n', 'type A = 2n'],
      ['type A = `a${string}b`', 'type A = `c${string}d`'],
    ]) {
      expect(canonical(before!)).not.toBe(canonical(after!));
    }
  });
  it.each([
    ['packages/http/src/a.ts', 'export interface A { value?: string }'],
    ['packages/http/src/push.ts', "export type PushNotice = { type: 'changed' }"],
    ['apps/server/src/http/schemas.ts', 'export const body = z.object({ name: z.number() });'],
    ['apps/server/src/http/api-contract.ts', "export const routes = ['DELETE /api/a'];"],
    [
      'apps/server/src/http/app.ts',
      "app.post('/api/a', async c => c.json(await readBody(c, z.object({ name: z.number() })), 201));",
    ],
  ])('改 %s 而不升版本失败', (path, source) => {
    const root = fixture();
    writeFileSync(join(root, path), source);
    expect(() => verify(root, 1)).toThrow(/fingerprint/);
  });
  it('删除文件影响指纹；改无关业务实现不影响路由提取', () => {
    const root = fixture();
    const before = fingerprint(root);
    rmSync(join(root, 'packages/http/src/a.ts'));
    expect(fingerprint(root)).not.toEqual(before);
    expect(extractRoutes("app.get('/api/a', c => c.json(service.a()));")).toEqual(
      extractRoutes("app.get('/api/a', c => c.json(service.b()));"),
    );
  });
  it('追加新版本成功；同版本重录和篡改历史失败', () => {
    const root = fixture();
    expect(() => record(root, 1)).toThrow(/existing/);
    writeFileSync(join(root, 'packages/http/src/a.ts'), 'export interface A { value: number }');
    record(root, 2);
    verify(root, 2);
    verifyHistory(root, 'HEAD');
    const path = join(root, 'packages/connection/contracts/api-history.json');
    const entries = JSON.parse(readFileSync(path, 'utf8'));
    entries[0].fingerprint = 'changed';
    writeFileSync(path, JSON.stringify(entries));
    expect(() => verifyHistory(root, 'HEAD')).toThrow(/history/);
    expect(() => verifyHistory(root, 'missing-ref')).toThrow();
  });
});
