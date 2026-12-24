import { expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { localNetworkStatus } from '../src/permissions/local-network.ts';

const APP = 'dev.vibench.host';
const STATUSES = ['granted', 'denied', 'not_determined', 'unknown'];

interface Rule {
  app: string;
  chosen: boolean;
  denied: boolean;
  path?: string;
}
const allowed: Rule = { app: APP, chosen: true, denied: false };
const refused: Rule = { app: APP, chosen: true, denied: true };
// What macOS writes before the user has answered.
const unasked: Rule = { app: APP, chosen: false, denied: true };
const other: Rule = { app: 'com.example.other', chosen: true, denied: false };

const dict = (entries: Record<string, string>) =>
  `<dict>${Object.entries(entries)
    .map(([key, value]) => `<key>${key}</key>${value}`)
    .join('')}</dict>`;
const string = (value: string) => `<string>${value}</string>`;

function binaryPlist(root: string) {
  const made = spawnSync('/usr/bin/plutil', ['-convert', 'binary1', '-o', '-', '-'], {
    input: `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${root}</plist>`,
  });
  if (made.status !== 0) throw Error(String(made.stderr));
  return made.stdout;
}

/** A keyed archive like the system file: one flat object list, rules pointing at their strings by UID. */
function archive(fill: (add: (object: string) => string) => void) {
  const objects = [string('$null')];
  fill((object) => dict({ CF$UID: `<integer>${objects.push(object) - 1}</integer>` }));
  return binaryPlist(
    dict({
      $archiver: string('NSKeyedArchiver'),
      $version: '<integer>100000</integer>',
      $top: dict({ Generation: '<integer>1325</integer>' }),
      $objects: `<array>${objects.join('')}</array>`,
    }),
  );
}
const rulesFile = (rules: Rule[]) =>
  archive((add) => {
    add('<data>AAEC</data>');
    add('<real>1.5</real>');
    add('<date>2026-12-22T00:00:00Z</date>');
    for (const { app, chosen, denied, path } of rules)
      add(
        dict({
          SigningIdentifier: add(string(app)),
          Path: add(string(path ?? '$null')),
          WiFiBehavior: '<integer>0</integer>',
          DenyAll: '<false/>',
          MulticastPreferenceSet: `<${chosen}/>`,
          DenyMulticast: `<${denied}/>`,
        }),
      );
  });

it('reads what the user chose for this app', () => {
  expect(localNetworkStatus(rulesFile([other, allowed]), APP)).toBe('granted');
  expect(localNetworkStatus(rulesFile([other, refused]), APP)).toBe('denied');
  expect(localNetworkStatus(rulesFile([other, unasked]), APP)).toBe('not_determined');
  expect(localNetworkStatus(rulesFile([other]), APP)).toBe('not_determined');
});

it('several records of one app count together, and are unknown when they disagree', () => {
  const path = '/Applications/Vibench.app/Contents/MacOS/Vibench';
  expect(localNetworkStatus(rulesFile([allowed, { ...allowed, path }]), APP)).toBe('granted');
  expect(localNetworkStatus(rulesFile([refused, { ...refused, path }]), APP)).toBe('denied');
  expect(localNetworkStatus(rulesFile([unasked, { ...allowed, path }]), APP)).toBe('granted');
  expect(localNetworkStatus(rulesFile([allowed, { ...refused, path }]), APP)).toBe('unknown');
});

it('is unknown without a bundle id, even when a record has the path of the program', () => {
  const byPath = { ...allowed, app: 'vibench', path: '/Users/me/.vibench/bin/vibench' };
  expect(localNetworkStatus(rulesFile([byPath]), null)).toBe('unknown');
});

it('is unknown when the file is not in the format it knows', () => {
  const xml = Buffer.from(`<plist version="1.0">${dict({ $objects: '<array/>' })}</plist>`);
  const files = {
    empty: Buffer.alloc(0),
    text: Buffer.from('not a plist, but longer than the trailer of a binary one'),
    xml,
    'no $objects': binaryPlist(dict({ Version: '<integer>2</integer>' })),
    'no records': rulesFile([]),
    'records without the two keys': archive((add) => add(dict({ SigningIdentifier: add(string(APP)) }))),
    'one key of two': archive((add) =>
      add(dict({ SigningIdentifier: add(string(APP)), MulticastPreferenceSet: '<true/>' })),
    ),
  };
  for (const [name, file] of Object.entries(files))
    expect([name, localNetworkStatus(file, APP)]).toEqual([name, 'unknown']);
});

it('is unknown when only the record of this app cannot be read', () => {
  const file = archive((add) => {
    for (const [app, denied] of [
      [APP, '<integer>0</integer>'],
      ['com.example.other', '<false/>'],
    ] as const)
      add(dict({ SigningIdentifier: add(string(app)), MulticastPreferenceSet: '<true/>', DenyMulticast: denied }));
  });
  expect(localNetworkStatus(file, APP)).toBe('unknown');
  expect(localNetworkStatus(file, 'com.example.other')).toBe('granted');
});

/** The same draws every run, so a failure is the code's and not the draw's. */
function seeded(seed: number) {
  return (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
}
function expected(rules: Rule[], app: string) {
  if (rules.length === 0) return 'unknown';
  const answers = new Set(rules.filter((rule) => rule.app === app && rule.chosen).map((rule) => rule.denied));
  if (answers.size === 2) return 'unknown';
  return answers.has(true) ? 'denied' : answers.has(false) ? 'granted' : 'not_determined';
}

it('any records read as the rule says, and a damaged file never throws', () => {
  const draw = seeded(20261222);
  // Near misses of one another, one past the 15 characters a length fits in, one outside ASCII.
  const apps = [APP, 'dev.vibench', 'dev.vibench.host.helper', 'a', 'com.例子.应用'];
  const seen = new Map<string, number>();
  for (let round = 0; round < 60; round++) {
    // Every tenth file has more objects than a one-byte reference can address.
    const count = round % 10 === 9 ? 150 : draw(8);
    const rules = Array.from({ length: count }, () => ({
      app: count > 8 && draw(20) ? `com.example.app${draw(400)}` : apps[draw(apps.length)]!,
      chosen: draw(2) === 0,
      denied: draw(3) === 0,
      path: draw(2) ? '/Applications/Some.app' : undefined,
    }));
    const file = rulesFile(rules);
    for (const app of apps) {
      const status = expected(rules, app);
      expect([round, app, localNetworkStatus(file, app)]).toEqual([round, app, status]);
      seen.set(status, (seen.get(status) ?? 0) + 1);
    }
    for (let i = 0; i < 40; i++) {
      expect(STATUSES).toContain(localNetworkStatus(file.subarray(0, draw(file.length)), APP));
      const damaged = Buffer.from(file);
      // Half of the damage goes to the trailer, which says where everything else is.
      for (let n = draw(6); n >= 0; n--) damaged[draw(2) ? draw(file.length) : file.length - 1 - draw(32)] = draw(256);
      expect(STATUSES).toContain(localNetworkStatus(damaged, APP));
    }
  }
  expect([...seen.keys()].sort()).toEqual([...STATUSES].sort());
});
