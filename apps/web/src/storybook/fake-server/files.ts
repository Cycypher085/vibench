import { embedDocument, isPageFragment, PAGE_SKELETON } from '@vibench/connection/artifact-page';
import type { ApiClient } from '@/lib/api/client.ts';
import type { FileRef, FileState } from '@/lib/api/types.ts';
import { fileKind } from '@/lib/files.ts';
import { textOpening } from '@/lib/text-opening.ts';
import sampleImage from '../data/sample-screenshot.png';
import { apiError, notFound, type Stage } from './stage.ts';
import type { DeviceFile, HeldFile, HeldIssueItem, HeldVersion, SubmittedFile, World } from './world.ts';

// The stored files (kb/docs/server-api.md「文件」): every artifact's version, the evidence and the
// reports of the submissions, the attachments, each by its own id (fil_…) in `world.files`, with no
// type of its own. GET /api/issues/:issueId/files/:fileId gives its bytes, …/state how it stands on
// its device. The scenes and the pretend server's calls make them the same way (`holdFile`), only
// their ids differ (`FileIds`).

/** Up to this size a submitted file is stored as it was; bigger, it is read from its device (the server's STORED_FILE_BYTES). */
const STORED_FILE_BYTES = 1024 * 1024;

/** What an image a story gives no file for shows: a screenshot of some page. */
export const SAMPLE_IMAGE: string = sampleImage;

export function fileCalls(stage: Stage): Pick<ApiClient, 'fileUrl' | 'pageUrl' | 'embedUrl' | 'readFileText' | 'fileState'> {
  return {
    fileUrl: (issueId, fileId) => goneUrl(stage, fileId) ?? urlOf(stage.world, fileOf(stage, issueId, fileId)),
    pageUrl: (issueId, fileId) => goneUrl(stage, fileId) ?? pageUrlOf(stage.world, fileOf(stage, issueId, fileId)),
    embedUrl: (issueId, fileId) => goneUrl(stage, fileId) ?? embedUrlOf(stage.world, fileOf(stage, issueId, fileId)),
    readFileText: (issueId, fileId, limit) => {
      stage.fileReads.push(fileId);
      return stage.answer('readFileText', () => {
        const text = currentText(stage, fileOf(stage, issueId, fileId));
        return textOpening(new TextEncoder().encode(text), limit);
      });
    },
    fileState: (issueId, fileId) => {
      stage.fileStateReads.push(fileId);
      return stage.answer('fileState', () => stateOf(stage, fileOf(stage, issueId, fileId)));
    },
  };
}

/**
 * The address of a file deleted since (with its batch): an address is no read, the page may still
 * make one while it hears of the deletion; nothing is there. Undefined for any other file.
 */
function goneUrl(stage: Stage, fileId: string): string | undefined {
  return stage.goneFiles.has(fileId) ? 'data:,' : undefined;
}

/** A file of the issue; anyone else's, or none of that id, is 404, as …/files/:fileId is. */
function fileOf(stage: Stage, issueId: string, fileId: string): HeldFile {
  const held = stage.world.files?.[fileId];
  if (held?.issueId !== issueId) throw notFound();
  return held;
}

/**
 * Where a file's bytes are: what its device holds now for a file not stored, else the file the story
 * gave, a text file's text as a data address, an HTML page's text as a blob (same-origin, like the
 * server's …/file), or, for an image with none given, a sample screenshot.
 */
function urlOf(world: World, file: HeldFile): string {
  const given = givenUrl(world, file);
  if (given) return given;
  // An address is no read: a file the device cannot give still has one (…/files/:fileId answers the error).
  const text = textOf(world, file);
  if (fileKind(file.mime) === 'text') return `data:${file.mime};charset=utf-8,${encodeURIComponent(text)}`;
  if (fileKind(file.mime) === 'page' && text) return pageBlob(text);
  return fileKind(file.mime) === 'image' ? SAMPLE_IMAGE : `data:${file.mime};base64,`;
}

/**
 * Where the page shows an HTML file (…?view=page): its text after PAGE_SKELETON when it is a page
 * fragment, as the server does it; a complete document, a file the story gave an address for (its
 * bytes are not played here) or anything else, where fileUrl is.
 */
function pageUrlOf(world: World, file: HeldFile): string {
  const text = textOf(world, file);
  if (fileKind(file.mime) !== 'page' || givenUrl(world, file) || !text) return urlOf(world, file);
  return isPageFragment(new TextEncoder().encode(text)) ? pageBlob(PAGE_SKELETON + text) : urlOf(world, file);
}

/**
 * Where a plan's embedded preview frames an HTML file (…?view=embed): its text as embedDocument makes
 * it, the server's way (the skeleton for a fragment, its own CSP and refresh metas out, the measuring
 * script at its end). A file the story gave an address for, or anything else, where fileUrl is.
 */
function embedUrlOf(world: World, file: HeldFile): string {
  const text = textOf(world, file);
  if (fileKind(file.mime) !== 'page' || givenUrl(world, file) || !text) return urlOf(world, file);
  return pageBlob(embedDocument(text));
}

/** The address the story gave for the file's bytes: what its device holds now, or the file submitted. */
function givenUrl(world: World, file: HeldFile): string | undefined {
  return (!file.stored && world.deviceFiles?.[file.id]?.url) || world.fileUrls?.[file.id];
}

/** The text a story gave a file: stored, as submitted; else what its device holds now. */
function textOf(world: World, file: HeldFile): string {
  return file.stored ? file.text : (world.deviceFiles?.[file.id]?.text ?? '');
}

/** One blob: address per page text, the same each time it is asked for. */
const pageBlobs = new Map<string, string>();
export function pageBlob(html: string): string {
  let url = pageBlobs.get(html);
  if (!url) pageBlobs.set(html, (url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))));
  return url;
}

/**
 * How a file stands now, as …/state answers: stored; or, read from its device, there unchanged or
 * changed, gone, unreadable (the raw message), its device offline. Failing to read it is a state,
 * not an error.
 */
function stateOf(stage: Stage, file: HeldFile): FileState {
  if (file.stored) return { state: 'stored', size: file.size, modifiedAt: file.modifiedAt };
  const device = deviceFile(stage, file);
  const state = device.state ?? 'same';
  if (state === 'gone' || state === 'offline' || state === 'unreadable')
    return { state, size: null, modifiedAt: null, message: device.message ?? failureMessage(state) };
  return { state, size: device.size ?? file.size, modifiedAt: device.modifiedAt ?? file.modifiedAt };
}

/** The file on its device as the story has it, offline when its device is (the story's state first). */
function deviceFile(stage: Stage, file: HeldFile): DeviceFile {
  const held = stage.world.deviceFiles?.[file.id] ?? {};
  if (held.state) return held;
  const online = stage.world.devices.find((device) => device.id === file.deviceId)?.online ?? true;
  return online ? held : { ...held, state: 'offline' };
}

/** The device's own words when a story gives none, as the server passes them on. */
function failureMessage(state: 'gone' | 'offline' | 'unreadable'): string {
  return { gone: '文件不存在', offline: 'Dispatcher 不在线', unreadable: '读不出这个文件' }[state];
}

/**
 * The text a file holds, as …/files/:fileId reads it: stored, the text submitted; read from its
 * device, what it holds now, or the server's refusal when it cannot be read (410, 503, 502).
 */
function currentText(stage: Stage, file: HeldFile): string {
  if (file.stored) return file.text;
  const device = deviceFile(stage, file);
  if (device.state === 'gone') throw apiError({ status: 410, code: 'file_gone', message: '文件已经不在原来的位置' });
  if (device.state === 'offline')
    throw apiError({ status: 503, code: 'device_offline', message: '设备离线，暂时读不到这个文件' });
  if (device.state === 'unreadable')
    throw apiError({ status: 502, code: 'file_unreadable', message: device.message ?? failureMessage('unreadable') });
  return device.text ?? '';
}

// ---- making them ----

/**
 * The ids a file, an artifact item and its version get: the pretend server's calls make new ones,
 * the scenes readable ones that do not depend on the order stories run in (`sceneIds`).
 */
export interface FileIds {
  file(name: string): string;
  item(name: string): string;
  version(name: string, version: number): string;
}

/** Where a file comes from: its issue, the device and the path it was submitted from (null for an attachment), when. */
export interface FileOrigin {
  issueId: string;
  deviceId: string | null;
  path: string | null;
  at: string;
  /** When it was modified on its device; `at` without. */
  modifiedAt?: string | null;
  width?: number | null;
  height?: number | null;
}

/**
 * A submitted file, held as the server holds it: up to 1 MB (or `stored`) with its bytes, a bigger
 * one only where it is, its text kept as its device holds it (`world.deviceFiles`). The file of an
 * image, a PDF or a page goes into `world.fileUrls`.
 */
export function holdFile(world: World, ids: FileIds, file: SubmittedFile, origin: FileOrigin): HeldFile {
  const size = file.text === undefined ? (file.size ?? 0) : new TextEncoder().encode(file.text).length;
  const stored = file.stored ?? size <= STORED_FILE_BYTES;
  const id = ids.file(file.name);
  const held: HeldFile = {
    id,
    issueId: origin.issueId,
    name: file.name,
    mime: file.mime,
    size,
    stored,
    deviceId: origin.deviceId,
    path: origin.path,
    // Stored text files keep their text; the bytes of the others are not played here.
    text: stored ? (file.text ?? '') : '',
    sha256: fakeDigest(`${id}:${size}`),
    modifiedAt: origin.modifiedAt === undefined ? origin.at : origin.modifiedAt,
    width: origin.width ?? null,
    height: origin.height ?? null,
  };
  (world.files ??= {})[id] = held;
  if (file.url) (world.fileUrls ??= {})[id] = file.url;
  if (!stored && file.text !== undefined) (world.deviceFiles ??= {})[id] = { ...world.deviceFiles?.[id], text: file.text };
  return held;
}

/**
 * The number of the item's next version: one more than the highest it ever gave, so a deleted one
 * is not used again (the server's issue_items.lastVersion). An item made anew starts from 1.
 */
export function claimVersion(item: HeldIssueItem): number {
  item.lastVersion = Math.max(item.lastVersion ?? 0, ...item.versions.map((held) => held.version)) + 1;
  return item.lastVersion;
}

/**
 * The file as the next version of the issue's artifact of its name, made when there is none. Its
 * version holds the file, not its text. (An attachment is no item: only its file is held.)
 */
export function addVersion(world: World, ids: FileIds, file: HeldFile, sessionId: string | null, at: string): HeldVersion {
  let item = world.issueItems.find(
    (held) => held.issueId === file.issueId && held.type === 'artifact' && held.name === file.name,
  );
  if (!item) {
    item = {
      id: ids.item(file.name),
      issueId: file.issueId,
      type: 'artifact',
      name: file.name,
      createdAt: at,
      updatedAt: at,
      versions: [],
    } satisfies HeldIssueItem;
    world.issueItems.push(item);
  }
  const number = claimVersion(item);
  const version: HeldVersion = {
    id: ids.version(file.name, number),
    issueItemId: item.id,
    version: number,
    content: '',
    filePath: null,
    sessionId,
    requestId: null,
    file: {
      id: file.id,
      path: file.path,
      mime: file.mime,
      size: file.size,
      sha256: file.sha256,
      stored: file.stored,
      deviceId: file.deviceId,
      modifiedAt: file.modifiedAt,
      width: file.width,
      height: file.height,
    },
    sessionReadOnly: false,
    annotations: [],
    decision: null,
    decidedAt: null,
    executionSessionId: null,
    createdAt: at,
    updatedAt: at,
  };
  item.versions.push(version);
  item.updatedAt = at;
  return version;
}

/**
 * What a plan's version records when it comes (`IssueItemVersion.artifactVersions`): the latest
 * version of each of the issue's artifacts right then, by the artifact's item id. `{}` without any.
 */
export function recordedArtifacts(issueItems: HeldIssueItem[], issueId: string): Record<string, string> {
  const artifacts = issueItems.filter((item) => item.issueId === issueId && item.type === 'artifact' && item.versions.length > 0);
  return Object.fromEntries(
    artifacts.map((item) => [item.id, item.versions.reduce((newest, held) => (held.version > newest.version ? held : newest)).id]),
  );
}

/** The file as a submission names it, with the version of an artifact it also is (none for the others). */
export function refOf(world: World, file: HeldFile): FileRef {
  const item = world.issueItems.find(
    (held) => held.type === 'artifact' && held.versions.some((version) => version.file?.id === file.id),
  );
  const version = item?.versions.find((held) => held.file?.id === file.id);
  return {
    id: file.id,
    name: file.name,
    mime: file.mime,
    size: file.size,
    stored: file.stored,
    deviceId: file.deviceId,
    path: file.path,
    artifact: item && version ? { itemId: item.id, version: version.version } : null,
  };
}

/** 64 hex digits standing in for the file's SHA-256: the pretend server does not hash. */
function fakeDigest(text: string): string {
  let hash = 0x811c9dc5;
  let out = '';
  for (let pass = 0; out.length < 64; pass += 1) {
    for (const char of `${pass}${text}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    out += hash.toString(16).padStart(8, '0');
  }
  return out.slice(0, 64);
}
