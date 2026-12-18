// What `vibench upgrade` makes of codesign (P19, live-switch spec 准备阶段 3): reading `codesign -dv` the way
// deploy/release/sign.ts does (Developer ID, ad-hoc, a signature without a team), and the rules that compare
// the installed bin/vibench with the new package's two programs. The real codesign runs once, on /usr/bin/true.
import { afterAll, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSignature, SIGNED_BINARIES } from '../../../../deploy/release/sign.ts';
import {
  checkSigners,
  IDENTIFIERS,
  codesignFile,
  parseSignature,
  rollbackNotice,
  SIGNER_CHANGE_VARIABLE,
  type FileSignature,
} from '../../src/admin/signature.ts';
import { tempDir } from '../support/run.ts';

const work = tempDir('vb-sig-');
afterAll(() => work.remove());

/** deploy/test's stand-in for codesign: the signature is a comment line in the file. */
const FAKE_CODESIGN = join(import.meta.dirname, '../../../../deploy/test/fake-codesign');

// The shapes `codesign -dv --verbose=2` prints on standard error (as deploy/test/fake-codesign and the real one).
const DEVELOPER_ID = [
  'Executable=/x/bin/vibench',
  'Identifier=dev.vibench.cli',
  'Format=Mach-O thin (arm64)',
  'CodeDirectory v=20500 size=1 flags=0x10000(runtime) hashes=1+0 location=embedded',
  'Signature size=9000',
  'Authority=Developer ID Application: Test Person (ABCDE12345)',
  'Authority=Developer ID Certification Authority',
  'Authority=Apple Root CA',
  'Timestamp=Nov 14, 2026 at 10:00:00',
  'TeamIdentifier=ABCDE12345',
  '',
].join('\n');
const AD_HOC = [
  'Executable=/x/bin/vibench',
  'Identifier=a.out',
  'CodeDirectory v=20400 size=1 flags=0x20002(adhoc,linker-signed) hashes=1+0 location=embedded',
  'Signature=adhoc',
  'TeamIdentifier=not set',
  '',
].join('\n');
const NO_TEAM = [
  'Executable=/usr/bin/true',
  'Identifier=com.apple.true',
  'CodeDirectory v=20400 size=231 flags=0x0(none) hashes=2+2 location=embedded',
  'Platform identifier=26',
  'Authority=macOS Software Signing',
  'Authority=Apple Code Signing Certification Authority',
  'Authority=Apple Root CA',
  'TeamIdentifier=not set',
  '',
].join('\n');

describe('reading codesign -dv', () => {
  test('Developer ID, ad-hoc, and a signature without a team', () => {
    expect(parseSignature(DEVELOPER_ID)).toEqual({
      identifier: 'dev.vibench.cli',
      authority: 'Developer ID Application: Test Person (ABCDE12345)',
      teamId: 'ABCDE12345',
    });
    expect(parseSignature(AD_HOC)).toEqual({ identifier: 'a.out', authority: 'adhoc', teamId: null });
    expect(parseSignature(NO_TEAM)).toEqual({
      identifier: 'com.apple.true',
      authority: 'macOS Software Signing',
      teamId: null,
    });
  });

  test('the same reading as deploy/release/sign.ts, through the same codesign', () => {
    const signed = join(work.path, 'signed');
    writeFileSync(
      signed,
      '#!/bin/sh\n# fake-signature dev.vibench.cli|Developer ID Application: Test Person (ABCDE12345)\n',
    );
    const unsigned = join(work.path, 'unsigned');
    writeFileSync(unsigned, '#!/bin/sh\n');
    for (const file of [signed, unsigned]) {
      const theirs = readSignature(file, FAKE_CODESIGN);
      const ours = codesignFile(file, FAKE_CODESIGN);
      expect(ours.invalid).toBeNull();
      expect(ours.signature).toEqual({
        identifier: theirs.identifier,
        authority: theirs.authority,
        teamId: theirs.teamId,
      });
    }
    expect(codesignFile(signed, FAKE_CODESIGN).signature?.teamId).toBe('ABCDE12345');
    expect(codesignFile(unsigned, FAKE_CODESIGN).signature?.authority).toBe('adhoc');
  });

  test('the real codesign on /usr/bin/true: both calls run and the reading matches sign.ts', () => {
    const theirs = readSignature('/usr/bin/true');
    const ours = codesignFile('/usr/bin/true');
    expect(ours).toEqual({
      signature: { identifier: theirs.identifier, authority: theirs.authority, teamId: theirs.teamId },
      unreadable: null,
      invalid: null,
    });
    expect(ours.signature).toMatchObject({ identifier: 'com.apple.true', teamId: null });
    const missing = codesignFile(join(work.path, 'no-such-file'));
    expect(missing.signature).toBeNull();
    expect(missing.unreadable).toContain('No such file or directory');
    expect(missing.invalid).toContain('No such file or directory');
  });
});

const T = 'ABCDE12345';
const U = 'ZZZZZ99999';
const ok = (signature: FileSignature['signature']): FileSignature => ({ signature, unreadable: null, invalid: null });
const team = (teamId: string, identifier: string): FileSignature =>
  ok({ identifier, authority: `Developer ID Application: Someone (${teamId})`, teamId });
const adhoc = ok({ identifier: 'vibench-55aa', authority: 'adhoc', teamId: null });
/** A package's two programs signed by `teamId` (with the right identifiers unless given), or ad-hoc. */
const pkg = (teamId: string | null, identifiers = ['dev.vibench.cli', 'dev.vibench.dispatcher']) => ({
  'bin/vibench': teamId ? team(teamId, identifiers[0]!) : adhoc,
  'bin/vibench-dispatcher': teamId ? team(teamId, identifiers[1]!) : adhoc,
});
const declared = (teamId: string | null) =>
  teamId ? { identity: `Developer ID Application: Someone (${teamId})`, teamId } : null;
const V = '0.19.0-local.202611140900';
const HOME = '/Users/someone/.vibench';

function check(current: FileSignature, incoming: ReturnType<typeof pkg>, allow = false, signing = declared(null)) {
  return checkSigners({ home: HOME, version: V, current, incoming, declared: signing, allow });
}

describe('the rules (spec 准备阶段 3)', () => {
  test('the optional App has the release identifier and the same team, even with a signer override', () => {
    expect(IDENTIFIERS).toEqual(SIGNED_BINARIES);
    const verify = (app: FileSignature, allow = false) => {
      const incoming = { ...pkg(T), 'app/Vibench.app': app };
      return check(team(T, 'dev.vibench.cli'), incoming, allow, declared(T));
    };
    const app = team(T, 'dev.vibench.host');
    expect(verify(app)).toEqual({});
    expect(() => verify(team(T, 'dev.vibench.other'))).toThrow('dev.vibench.host');
    expect(() => verify(team(U, 'dev.vibench.host'), true)).toThrow('Vibench.app');
    expect(() => verify({ ...app, invalid: 'bad' }, true)).toThrow('Vibench.app');
  });
  test('team T → team T with the right identifiers: passes, says nothing', () => {
    expect(check(team(T, 'dev.vibench.cli'), pkg(T), false, declared(T))).toEqual({});
  });

  test('team T → another team: refused with the fixed text; the variable lets it through with a warning', () => {
    expect(() => check(team(T, 'dev.vibench.cli'), pkg(U), false, declared(U))).toThrow(
      `没有升级：新包 ${V} 的程序由团队 ${U} 签名，现在装的是团队 ${T} 签名的。macOS 的隐私授权（文稿、桌面、iCloud 云盘等位置的访问）按签名团队记，换了团队这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要换（例如改用自己构建的包），设 ${SIGNER_CHANGE_VARIABLE}=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`,
    );
    const allowed = check(team(T, 'dev.vibench.cli'), pkg(U), true, declared(U));
    expect(allowed.warning).toContain(
      `!!! 警告：签名者变了（${T} → ${U}），因为设了 ${SIGNER_CHANGE_VARIABLE}=1 才继续。升级后隐私授权要在这台 Mac 前重新给 !!!`,
    );
  });

  test('team T → ad-hoc: refused, the variable lets it through', () => {
    expect(() => check(team(T, 'dev.vibench.cli'), pkg(null))).toThrow(
      `没有升级：新包 ${V} 的程序没有 Developer ID 签名（ad-hoc），现在装的是团队 ${T} 签名的。macOS 的隐私授权（文稿、桌面、iCloud 云盘等位置的访问）按签名团队记，换了团队这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要换（例如开发时试未签名的本地包），设 ${SIGNER_CHANGE_VARIABLE}=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`,
    );
    expect(check(team(T, 'dev.vibench.cli'), pkg(null), true).warning).toContain(`签名者变了（${T} → ad-hoc）`);
  });

  test('team T → team T with another identifier: refused, the variable lets it through', () => {
    const odd = pkg(T, ['dev.vibench.cli', 'com.example.dispatcher']);
    expect(() => check(team(T, 'dev.vibench.cli'), odd, false, declared(T))).toThrow(
      /程序标识.*com\.example\.dispatcher.*不是 dev\.vibench\.cli、dev\.vibench\.dispatcher.*VIBENCH_ALLOW_SIGNER_CHANGE=1/,
    );
    expect(check(team(T, 'dev.vibench.cli'), odd, true, declared(T)).warning).toContain('!!! 警告：签名者变了');
  });

  test('ad-hoc → team T: passes, the first signed version asks once more', () => {
    expect(check(adhoc, pkg(T), false, declared(T))).toEqual({
      notice: '第一次换成签名的版本：隐私授权会再问一次，之后同团队的升级不再问。',
    });
    // A signature without a team (not ad-hoc) is no team either.
    expect(
      check(ok({ identifier: 'x', authority: 'Some Cert', teamId: null }), pkg(T), false, declared(T)).notice,
    ).toContain('第一次换成签名的版本');
  });

  test('ad-hoc → ad-hoc: passes, every upgrade asks again', () => {
    expect(check(adhoc, pkg(null))).toEqual({ notice: '新旧都没签名：每次升级后隐私授权都要重新点。' });
  });

  test('the current signature unreadable: refused with codesign’s words; the variable lets it through', () => {
    const unreadable: FileSignature = {
      signature: null,
      unreadable: `${HOME}/bin/vibench: No such file or directory`,
      invalid: `${HOME}/bin/vibench: No such file or directory`,
    };
    expect(() => check(unreadable, pkg(T), false, declared(T))).toThrow(
      `没有升级：读不出现在的 ${HOME}/bin/vibench 的签名（codesign：${HOME}/bin/vibench: No such file or directory），没法确认隐私授权会不会失效。确认无妨就设 ${SIGNER_CHANGE_VARIABLE}=1 再运行。`,
    );
    expect(check(unreadable, pkg(T), true, declared(T)).warning).toContain('!!! 警告：');
  });

  test('a new program that fails --verify --strict: refused, the variable does not help', () => {
    const broken = {
      ...pkg(T),
      'bin/vibench-dispatcher': {
        ...team(T, 'dev.vibench.dispatcher'),
        invalid: 'x: invalid signature (code or signature have been modified)',
      },
    };
    for (const allow of [false, true])
      expect(() => check(team(T, 'dev.vibench.cli'), broken, allow, declared(T))).toThrow(
        '没有升级：新包的 bin/vibench-dispatcher 签名校验不过（codesign：x: invalid signature (code or signature have been modified)）：包被改过或损坏。',
      );
    const unreadable = { ...pkg(T), 'bin/vibench': { signature: null, unreadable: 'x: not signed', invalid: null } };
    expect(() => check(team(T, 'dev.vibench.cli'), unreadable, true, declared(T))).toThrow(
      '没有升级：新包的 bin/vibench 签名校验不过（codesign：x: not signed）',
    );
  });

  test('a signature that is not what its build.json says: refused, the variable does not help', () => {
    for (const allow of [false, true]) {
      // build.json says signing: null, the programs are signed.
      expect(() => check(adhoc, pkg(T), allow, declared(null))).toThrow(
        `没有升级：新包的 bin/vibench 实际由团队 ${T} 签名，它的 build.json 写的是 ad-hoc（signing: null）：包不完整或不是这个版本。`,
      );
      // build.json says team T, the programs are ad-hoc.
      expect(() => check(adhoc, pkg(null), allow, declared(T))).toThrow(
        `没有升级：新包的 bin/vibench 实际由 ad-hoc 签名，它的 build.json 写的是团队 ${T}：包不完整或不是这个版本。`,
      );
      // build.json says team U.
      expect(() => check(team(T, 'dev.vibench.cli'), pkg(T), allow, declared(U))).toThrow('build.json 写的是团队');
    }
  });
});

describe('rollback only says', () => {
  test('a line when the version it goes back to is signed by someone else; nothing otherwise', () => {
    expect(rollbackNotice(team(T, 'dev.vibench.cli'), adhoc, '0.18.0')).toBe(
      '注意：0.18.0 的程序是 ad-hoc 签名的，现在的是团队 ABCDE12345：回去之后 macOS 的隐私授权（文稿、桌面、iCloud 云盘等位置的访问）可能要在这台 Mac 前重新给。',
    );
    expect(rollbackNotice(adhoc, team(U, 'dev.vibench.cli'), '0.18.0')).toContain(
      `0.18.0 的程序是团队 ${U} 签名的，现在的是 ad-hoc`,
    );
    expect(rollbackNotice(team(T, 'dev.vibench.cli'), team(T, 'dev.vibench.cli'), '0.18.0')).toBeUndefined();
    expect(rollbackNotice(adhoc, adhoc, '0.18.0')).toBeUndefined();
    expect(rollbackNotice({ signature: null, unreadable: 'x', invalid: 'x' }, adhoc, '0.18.0')).toBeUndefined();
  });
});
