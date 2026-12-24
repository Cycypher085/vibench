// macOS keeps every app's Local Network choice in one keyed archive, a binary property list without a
// documented format. This reads the records of a single app and never guesses: whatever does not look the
// way it did on macOS 26 is `unknown`.

type Status = 'granted' | 'denied' | 'not_determined' | 'unknown';
type Ref = number;
/** One object of a binary property list. Containers hold references, so reading one never recurses. */
type Shallow = string | number | boolean | { uid: number } | Ref[] | Map<string, Ref> | null;

function binaryPlist(data: Uint8Array) {
  if (String.fromCharCode(...data.subarray(0, 8)) !== 'bplist00') throw Error('not a binary property list');
  const bytes = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const uint = (at: number, size: number) => {
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + bytes.getUint8(at + i);
    return value;
  };
  const uints = (at: number, count: number, size: number) => {
    // A damaged length must not become a huge loop.
    if (count > data.length) throw RangeError('length past the end of the file');
    return Array.from({ length: count }, (_, i) => uint(at + i * size, size));
  };
  const trailer = data.length - 32;
  const offsetSize = uint(trailer + 6, 1);
  const refSize = uint(trailer + 7, 1);
  const offsets = uint(trailer + 24, 8);

  function read(ref: Ref): Shallow {
    let at = uint(offsets + ref * offsetSize, offsetSize);
    const marker = uint(at++, 1);
    const kind = marker >> 4;
    let count = marker & 15;
    if (marker === 8 || marker === 9) return marker === 9;
    if (kind === 1) return uint(at, 2 ** count);
    if (kind === 8) return { uid: uint(at, count + 1) };
    if (count === 15) {
      const size = 2 ** (uint(at, 1) & 15);
      count = uint(at + 1, size);
      at += 1 + size;
    }
    if (kind === 5) return String.fromCharCode(...uints(at, count, 1));
    if (kind === 6) return String.fromCharCode(...uints(at, count, 2));
    if (kind === 10) return uints(at, count, refSize);
    if (kind === 13) {
      const refs = uints(at, count * 2, refSize);
      return new Map(refs.slice(0, count).map((key, i) => [String(read(key)), refs[count + i]!]));
    }
    return null;
  }
  return { read, root: uint(trailer + 16, 8) };
}

interface Rule {
  app: Shallow;
  chosen: Shallow;
  denied: Shallow;
}
function rules(data: Uint8Array): Rule[] {
  const { read, root } = binaryPlist(data);
  const field = (object: Shallow, key: string) => {
    const ref = object instanceof Map ? object.get(key) : undefined;
    return ref === undefined ? null : read(ref);
  };
  const objects = field(read(root), '$objects');
  if (!Array.isArray(objects)) throw Error('not a keyed archive');
  const target = (value: Shallow) => {
    const ref = value !== null && typeof value === 'object' && 'uid' in value ? objects[value.uid] : undefined;
    return ref === undefined ? null : read(ref);
  };
  return objects
    .map(read)
    .filter((object) => object instanceof Map && object.has('SigningIdentifier'))
    .map((object) => ({
      app: target(field(object, 'SigningIdentifier')),
      chosen: field(object, 'MulticastPreferenceSet'),
      denied: field(object, 'DenyMulticast'),
    }));
}
const readable = (rule: Rule) =>
  typeof rule.app === 'string' && typeof rule.chosen === 'boolean' && typeof rule.denied === 'boolean';

function choice(all: Rule[], bundleId: string): Status {
  const own = all.filter((rule) => rule.app === bundleId);
  if (!all.some(readable) || !own.every(readable)) return 'unknown';
  // An app can have two records, one with its path and one without.
  const answers = new Set(own.filter((rule) => rule.chosen).map((rule) => rule.denied));
  if (answers.size === 0) return 'not_determined';
  if (answers.size === 2) return 'unknown';
  return answers.has(true) ? 'denied' : 'granted';
}

/** What the user chose for `bundleId` in the content of `com.apple.networkextension.plist`. Never throws. */
export function localNetworkStatus(data: Uint8Array, bundleId: string | null): Status {
  if (!bundleId) return 'unknown';
  try {
    return choice(rules(data), bundleId);
  } catch {
    return 'unknown';
  }
}
