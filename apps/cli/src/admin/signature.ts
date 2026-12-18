// Who signed the programs (P19, live-switch spec 准备阶段 3, S6). macOS keeps a privacy grant (TCC) for a launchd
// job by its program's designated requirement: identifier plus team for a Developer ID signature
// (kb/plans/2026-11-16-privacy-consent-prompts.md「现状」). So `vibench upgrade` reads the real signatures with
// codesign, the installed bin/vibench against the new package's
// programs including Vibench.app, and refuses a package signed by another team, ad-hoc, or under other identifiers, unless
// VIBENCH_ALLOW_SIGNER_CHANGE=1; a signature that is broken or not what the package's build.json says is refused
// always. The reading of `codesign -dv` is a copy of deploy/release/sign.ts's readSignature (src/ cannot import
// deploy/, see package.ts); test/admin/signature.test.ts checks that the two agree.

/** The real codesign; tests give another path or a fake SystemFacts.signature. */
const CODESIGN = '/usr/bin/codesign';
/** Lets an upgrade change who signed the programs (spec S6). Not in --help, like VIBENCH_ALLOW_TEST_PACKAGE. */
export const SIGNER_CHANGE_VARIABLE = 'VIBENCH_ALLOW_SIGNER_CHANGE';
/** The identifiers a signed package's programs carry (deploy/release/sign.ts SIGNED_BINARIES). */
export const IDENTIFIERS: Record<string, string> = {
  'bin/vibench': 'dev.vibench.cli',
  'bin/vibench-dispatcher': 'dev.vibench.dispatcher',
  'app/Vibench.app': 'dev.vibench.host',
};

export interface Signature {
  identifier: string;
  /** The first Authority line, or 'adhoc'. */
  authority: string;
  /** null for ad-hoc and for `TeamIdentifier=not set`. */
  teamId: string | null;
}

/** What codesign says about one file. */
export interface FileSignature {
  /** What `codesign -dv --verbose=2` read; null when it failed, `unreadable` saying why. */
  signature: Signature | null;
  unreadable: string | null;
  /** null when `codesign --verify --strict` passed, else the first line it printed. */
  invalid: string | null;
}

/** The text `codesign -dv --verbose=2` prints on standard error. */
export function parseSignature(text: string): Signature {
  const field = (name: string) => new RegExp(`^${name}=(.*)$`, 'm').exec(text)?.[1]?.trim();
  const team = field('TeamIdentifier');
  return {
    identifier: field('Identifier') ?? '',
    authority: /^Signature=adhoc$/m.test(text) ? 'adhoc' : (field('Authority') ?? ''),
    teamId: team && team !== 'not set' ? team : null,
  };
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

/** Runs the two codesign calls on `file` (SystemFacts.signature). */
export function codesignFile(file: string, command = CODESIGN): FileSignature {
  const run = (args: string[]) =>
    Bun.spawnSync([command, ...args, file], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const verify = run(['--verify', '--strict']);
  const display = run(['-dv', '--verbose=2']);
  const said = (result: typeof verify) =>
    firstLine(result.stderr.toString()) || firstLine(result.stdout.toString()) || `退出码 ${result.exitCode}`;
  return {
    signature: display.exitCode === 0 ? parseSignature(display.stderr.toString()) : null,
    unreadable: display.exitCode === 0 ? null : said(display),
    invalid: verify.exitCode === 0 ? null : said(verify),
  };
}

/** A word in a Chinese sentence: a space before it when it starts with a Latin letter. */
function spaced(text: string): string {
  return /^[A-Za-z]/.test(text) ? ` ${text}` : text;
}

/** Who signed, in a message: `团队 X`, ` ad-hoc`, or the authority without a team (spaced). */
function signerOf(signature: Signature): string {
  if (signature.authority === 'adhoc') return spaced('ad-hoc');
  return spaced(signature.teamId ? `团队 ${signature.teamId}` : `${signature.authority}（没有团队）`);
}

/** The short form in the warning: the team id, or `ad-hoc`. */
function shortSigner(signature: Signature): string {
  if (signature.authority === 'adhoc') return 'ad-hoc';
  return signature.teamId ?? signature.authority;
}

export interface SignerCheck {
  /** Said and the upgrade goes on (a first signed version, or neither signed). */
  notice?: string;
  /** Said loudly: the variable let a change of signer through. */
  warning?: string;
}

export interface SignerInput {
  home: string;
  /** The new package's version. */
  version: string;
  /** The installed <home>/bin/vibench: launchd runs it, TCC keeps the grants under it. */
  current: FileSignature;
  /** The new package's programs, by path in the package (IDENTIFIERS' keys). */
  incoming: Record<string, FileSignature>;
  /** The new package's build.json signing. */
  declared: { identity: string; teamId: string } | null;
  /** SIGNER_CHANGE_VARIABLE is 1. */
  allow: boolean;
}

const PRIVACY = 'macOS 的隐私授权（文稿、桌面、iCloud 云盘等位置的访问）';

/**
 * The rules of spec 准备阶段 3. Throws (with the fixed texts) when the upgrade must not go on; what to say
 * otherwise. A broken signature or one that is not build.json's is refused even with `allow`: the package was
 * changed or is not this version.
 */
export function checkSigners(input: SignerInput): SignerCheck {
  const { home, version, current, incoming, declared, allow } = input;
  const signed: Record<string, Signature> = {};
  // Pre-App packages have only the two mandatory bin/ entries.
  const programs = Object.entries(IDENTIFIERS).filter(
    ([path]) => path !== 'app/Vibench.app' || Object.hasOwn(incoming, path),
  );
  for (const [path] of programs) {
    const found = incoming[path];
    if (!found?.signature || found.invalid)
      throw new Error(
        `没有升级：新包的 ${path} 签名校验不过（codesign：${found?.invalid ?? found?.unreadable ?? '没有读到'}）：包被改过或损坏。`,
      );
    const actual = found.signature;
    const matches = declared
      ? actual.authority !== 'adhoc' && actual.teamId === declared.teamId
      : actual.authority === 'adhoc';
    if (!matches)
      throw new Error(
        `没有升级：新包的 ${path} 实际由${signerOf(actual)} 签名，它的 build.json 写的是${declared ? `团队 ${declared.teamId}` : ' ad-hoc（signing: null）'}：包不完整或不是这个版本。`,
      );
    signed[path] = actual;
  }
  const program = signed['bin/vibench']!;
  const newTeam = declared?.teamId ?? null;
  const wrongIds = newTeam ? programs.filter(([path, id]) => signed[path]!.identifier !== id) : [];
  const allowed = (from: string, to: string): SignerCheck => ({
    warning: `\n!!! 警告：签名者变了（${from} → ${to}），因为设了 ${SIGNER_CHANGE_VARIABLE}=1 才继续。升级后隐私授权要在这台 Mac 前重新给 !!!\n\n`,
  });

  if (!current.signature) {
    if (!allow)
      throw new Error(
        `没有升级：读不出现在的 ${home}/bin/vibench 的签名（codesign：${current.unreadable ?? '没有读到'}），没法确认隐私授权会不会失效。确认无妨就设 ${SIGNER_CHANGE_VARIABLE}=1 再运行。`,
      );
    return allowed('读不出', shortSigner(program));
  }
  const oldTeam = current.signature.authority === 'adhoc' ? null : current.signature.teamId;
  if (wrongIds.length) {
    const ids = programs.map(([path]) => signed[path]!.identifier);
    const expected = programs.map(([, id]) => id);
    if (!allow)
      throw new Error(
        `没有升级：新包 ${version} 的程序标识是 ${ids.join('、')}，不是 ${expected.join('、')}。${PRIVACY}按签名团队和程序标识记，标识变了这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要装，设 ${SIGNER_CHANGE_VARIABLE}=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`,
      );
    return allowed(oldTeam ?? shortSigner(current.signature), `${newTeam}（标识 ${ids.join('、')}）`);
  }
  if (!oldTeam)
    return {
      notice: newTeam
        ? '第一次换成签名的版本：隐私授权会再问一次，之后同团队的升级不再问。'
        : '新旧都没签名：每次升级后隐私授权都要重新点。',
    };
  if (newTeam === oldTeam) return {};
  if (!allow)
    throw new Error(
      newTeam
        ? `没有升级：新包 ${version} 的程序由团队 ${newTeam} 签名，现在装的是团队 ${oldTeam} 签名的。${PRIVACY}按签名团队记，换了团队这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要换（例如改用自己构建的包），设 ${SIGNER_CHANGE_VARIABLE}=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`
        : `没有升级：新包 ${version} 的程序没有 Developer ID 签名（ad-hoc），现在装的是团队 ${oldTeam} 签名的。${PRIVACY}按签名团队记，换了团队这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要换（例如开发时试未签名的本地包），设 ${SIGNER_CHANGE_VARIABLE}=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`,
    );
  return allowed(oldTeam, newTeam ?? 'ad-hoc');
}

/**
 * rollback never refuses (it goes back to a version this Mac ran); one line when the version it goes back to
 * is signed by another team (or ad-hoc against a team). Nothing when either cannot be read.
 */
export function rollbackNotice(current: FileSignature, target: FileSignature, to: string): string | undefined {
  if (!current.signature || !target.signature) return undefined;
  const team = (signature: Signature) => (signature.authority === 'adhoc' ? null : signature.teamId);
  if (team(current.signature) === team(target.signature)) return undefined;
  return `注意：${to} 的程序是${signerOf(target.signature)} 签名的，现在的是${signerOf(current.signature)}：回去之后 ${PRIVACY}可能要在这台 Mac 前重新给。`;
}
