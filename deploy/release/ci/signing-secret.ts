// node deploy/release/ci/signing-secret.ts --p12 <file> --env <file> [--key CERT_P12_PASSWORD] [--apply]: puts the
// Developer ID certificate and its password where only the release workflow's `sign` job reads them, the environment
// `signing` (kb/docs/deployment.md「自动发布」). Without --apply it only checks. The password is read from the env file
// through envops, and both go to `gh` on its standard input: nothing of them is printed, is an argument, or is
// written to a file. Runs on the maintainer's machine; the environment has to be set up first (settings.ts).
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { repository } from '../published.ts';
import { environment, github } from './settings.ts';

/** What the workflow calls them. */
const CERTIFICATE = 'CERT_P12';
const PASSWORD = 'CERT_P12_PASSWORD';

/** The certificate in the .p12, when it is one Developer ID certificate with its key and nothing more. */
function certificateIn(p12: string, password: string): X509Certificate {
  const openssl = (...args: string[]) =>
    execFileSync('/usr/bin/openssl', ['pkcs12', '-in', p12, '-passin', 'stdin', ...args], {
      input: password + '\n',
      encoding: 'utf8',
      stdio: 'pipe',
    });
  const certificates = openssl('-nokeys').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
  // Read in memory only to see that there is one.
  const keys = openssl('-nocerts', '-nodes').match(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g) ?? [];
  if (certificates.length !== 1 || keys.length !== 1)
    throw Error(`${p12} 里应当正好有一张证书和一把私钥，现在是 ${certificates.length} 张、${keys.length} 把`);
  const certificate = new X509Certificate(certificates[0]);
  if (!/^CN=Developer ID Application: /m.test(certificate.subject))
    throw Error(`${p12} 里的不是 Developer ID Application 证书`);
  if (Date.parse(certificate.validTo) < Date.now()) throw Error(`${p12} 里的证书已经过期：${certificate.validTo}`);
  return certificate;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      p12: { type: 'string' },
      env: { type: 'string' },
      key: { type: 'string', default: PASSWORD },
      apply: { type: 'boolean' },
    },
  });
  const { p12, env, key, apply } = values;
  if (!p12 || !env)
    throw Error('用法：signing-secret.ts --p12 <文件> --env <文件> [--key CERT_P12_PASSWORD] [--apply]');
  const password = execFileSync('envops', ['read-value', env, '-K', key, '--unsafe'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).replace(/\r?\n$/, '');
  const certificate = certificateIn(p12, password);
  console.log(/^CN=(.*)$/m.exec(certificate.subject)![1]);
  console.log(`SHA-1 ${certificate.fingerprint.replaceAll(':', '')}，${certificate.validTo} 到期`);
  const open = environment('signing', []).differences(github);
  if (open.length) throw Error(`${repository} 的环境 signing 还没设好，先运行 settings.ts --apply：${open.join('；')}`);
  if (!apply) return console.log(`核对过了，没有写入。加 --apply 写进 ${repository} 的环境 signing`);
  const store = (name: string, input: string) =>
    execFileSync('gh', ['secret', 'set', name, '--env', 'signing', '--repo', repository], {
      input,
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  store(CERTIFICATE, readFileSync(p12).toString('base64'));
  store(PASSWORD, password);
  console.log(`已写进 ${repository} 的环境 signing：${CERTIFICATE}、${PASSWORD}`);
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    // A failed command's own error has its output in it, but never what went to its input.
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
