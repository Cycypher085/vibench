import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { packageSites } from './pages-package.mjs';

test('split hosted artifacts and reject drift, path escape, shared origin or unsafe CSP', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pages-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, 'src'),
    dest = join(root, 'dest');
  mkdirSync(join(src, 'sandbox'), { recursive: true });
  const names = ['index.html', 'sw.js', 'manifest.webmanifest', 'sandbox/frame.html', 'sandbox/frame.js'];
  for (const name of [...names, 'preview.png']) writeFileSync(join(src, name), name);
  const built = {
    mode: 'hosted',
    origin: 'https://app.example',
    sandboxOrigin: 'https://frame.example',
    relayUrl: 'wss://relay.example/ws',
    csp: "frame-src https://frame.example; frame-ancestors 'none'",
    sandboxCsp: "connect-src 'none'; frame-ancestors 'self' https://app.example",
    files: Object.fromEntries(names.map((n) => [n, createHash('sha256').update(n).digest('hex')])),
  };
  const manifest = (changes) => writeFileSync(join(src, 'build.json'), JSON.stringify({ ...built, ...changes }));
  manifest({});
  packageSites(src, dest);
  assert.deepEqual(readdirSync(join(dest, 'sandbox')).sort(), ['_headers', 'frame.html', 'frame.js']);
  assert.deepEqual(readdirSync(join(dest, 'app')).sort(), ['_headers', 'build.json', ...names.slice(0, 3)].sort());
  assert.match(readFileSync(join(dest, 'app/_headers'), 'utf8'), /\/sw.js\n  Cache-Control: no-cache/);
  assert.throws(() => packageSites(src, dest), /EEXIST/);
  for (const changes of [
    { sandboxOrigin: built.origin },
    { csp: built.csp + '\n/*' },
    { csp: built.csp + "; script-src 'unsafe-eval'" },
    { files: { ...built.files, '../escape': 'test' } },
  ]) {
    manifest(changes);
    assert.throws(() => packageSites(src, join(root, 'rejected')), assert.AssertionError);
  }
  manifest({});
  writeFileSync(join(src, 'sw.js'), 'changed');
  assert.throws(() => packageSites(src, join(root, 'rejected')), /sw\.js/);
});
