// Offline only. Package a *trusted local build* for two distinct Pages origins.
// Never copy an entire directory (local previews and credentials must stay local).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function packageSites(source, destination) {
  const root = realpathSync(source);
  function read(name) {
    const path = join(root, name);
    assert.equal(realpathSync(path), path);
    assert(lstatSync(path).isFile());
    return readFileSync(path);
  }
  const bytes = read('build.json');
  const build = JSON.parse(bytes);
  assert.equal(build.mode, 'hosted');
  const { origin, sandboxOrigin, relayUrl, csp, sandboxCsp, files } = build;
  for (const value of [origin, sandboxOrigin]) {
    const url = new URL(value);
    assert.equal(url.origin, value);
    assert(
      url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)),
    );
  }
  assert.notEqual(origin, sandboxOrigin);
  assert.equal(new URL(relayUrl).protocol, origin.startsWith('https:') ? 'wss:' : 'ws:');
  assert.equal(new URL(origin).protocol, new URL(sandboxOrigin).protocol);
  for (const policy of [csp, sandboxCsp]) assert(typeof policy === 'string' && /^[ -~]{1,1800}$/.test(policy));
  assert(csp.includes("frame-ancestors 'none'") && csp.includes(sandboxOrigin) && !csp.includes("'unsafe-eval'"));
  assert(sandboxCsp.includes("connect-src 'none'") && sandboxCsp.endsWith("frame-ancestors 'self' " + origin));
  for (const name of ['index.html', 'sw.js', 'manifest.webmanifest', 'sandbox/frame.html', 'sandbox/frame.js'])
    assert(Object.hasOwn(files, name));
  const output = new Map();
  for (const [name, digest] of Object.entries(files)) {
    assert(/^(?:assets\/|icons\/|export\/)?[A-Za-z0-9_-][\w.-]*$|^sandbox\/frame\.(?:html|js)$/.test(name));
    assert(!['build.json', '_headers', '_redirects', '_worker.js'].includes(name));
    const content = read(name);
    assert.equal(createHash('sha256').update(content).digest('hex'), digest, name);
    output.set(name.startsWith('sandbox/') ? name : 'app/' + name, content);
  }
  output.set('app/build.json', bytes);
  for (const [site, policy] of [
    ['app', csp],
    ['sandbox', sandboxCsp],
  ]) {
    const rules = [
      '/*',
      '  Content-Security-Policy: ' + policy,
      '  Referrer-Policy: no-referrer',
      '  X-Content-Type-Options: nosniff',
      '  X-Robots-Tag: noindex',
    ];
    if (site === 'app') {
      rules.push('/assets/*', '  Cache-Control: public, max-age=31536000, immutable');
      for (const path of ['/', '/index.html', '/build.json', '/sw.js', '/manifest.webmanifest'])
        rules.push(path, '  Cache-Control: no-cache, must-revalidate');
    } else rules.push('  Cache-Control: no-cache, must-revalidate');
    output.set(site + '/_headers', rules.join('\n') + '\n');
  }
  mkdirSync(destination, { mode: 0o700 });
  for (const [name, content] of output) {
    const path = join(destination, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { flag: 'wx' });
  }
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(process.argv[2], 'Expected a new output directory');
  packageSites(fileURLToPath(new URL('../dist-hosted/', import.meta.url)), resolve(process.argv[2]));
}
