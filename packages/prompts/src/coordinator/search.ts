import { threadEntry, type ThreadEntry, threadKey, type ThreadOf } from './thread.ts';

// What `search` returns (kb/plans/2026-12-22-message-search/router-search-tool.md「返回的样子」): how many entries
// there are and whose, so that the reader knows whether to narrow the search, then the lines. A line that
// begins with a number is an entry's, no other line does.

/** null: entries are left out between the lines before and after. */
export type SearchLine = ThreadEntry | null;

export interface SearchInput {
  query: string;
  of: ThreadOf;
  /** Some of the entries were left out by who or when. */
  narrowed: boolean;
  total: number;
  /** Whose they are: user, router or a Worker's name, the one with the most first. */
  speakers: [name: string, count: number][];
  /** How many of them are among the lines. */
  shown: number;
  /** The entry the search asked for what is before of, and the one to ask with for more; null: none. */
  asked: string | null;
  before: string | null;
  lines: SearchLine[];
}

const SPEAKERS_MAX = 8;
const quoted = (query: string) => `"${query.trim().replace(/\s+/gu, ' ')}"`;
const entries = (count: number) => (count === 1 ? '1 entry' : `${count} entries`);
const coordinators = (count: number) => (count === 1 ? '1 Coordinator' : `${count} Coordinators`);
const speaker = (name: string) => (name === 'user' || name === 'router' ? name.toUpperCase() : '@' + name);

function speakersText(speakers: SearchInput['speakers']): string {
  const shown = speakers.slice(0, SPEAKERS_MAX);
  const rest = speakers.slice(SPEAKERS_MAX);
  return [
    ...shown.map(([name, count]) => `${count} ${speaker(name)}`),
    ...(rest.length ? [`${rest.reduce((sum, [, count]) => sum + count, 0)} from ${rest.length} others`] : []),
  ].join(', ');
}

function noneText(query: string, where: string, narrowed: boolean, project: boolean): string {
  const others = ['Try fewer or other words', ...(narrowed ? ['drop from, since and until'] : [])];
  if (project) others.push('search the project with project: true');
  const last = others.pop()!;
  const advice = others.length ? `${others.join(', ')}, or ${last}` : last;
  return `No entries match ${quoted(query)}${where}. All words must be in the same entry. ${advice}.`;
}

export function composeSearch(input: SearchInput): string {
  const { query, of, total, shown, asked, before } = input;
  if (!total) return noneText(query, of.coordinator ? ` in ${of.coordinator.id}` : '', input.narrowed, !of.coordinator);
  const found = `Found ${entries(total)} with ${quoted(query)}: ${speakersText(input.speakers)}.`;
  if (!shown) return `${found} None before ${asked}.`;
  const which = asked ? `The latest ${shown} before ${asked}` : shown < total ? `The latest ${shown}` : null;
  const marked = input.lines.some((line) => line?.hit);
  const part = which ? ` ${which}${marked ? ', marked ">"' : ''}:` : marked ? ' They are marked ">".' : '';
  const more = `More before these: search with before "${before}"${of.coordinator ? `, coordinator "${of.coordinator.id}"` : ''}.`;
  return [
    found + part,
    threadKey(of),
    ...input.lines.map((line) => (line ? threadEntry(line) : '--')),
    ...(before === null ? [] : [more]),
  ].join('\n');
}

/** One Coordinator of the project: how many of its entries match, and the latest of them. */
export interface ProjectSearchPlace {
  /** null: the one that asks. */
  coordinator: { id: string; title: string | null; ended: string | null } | null;
  total: number;
  lines: ThreadEntry[];
}

export interface ProjectSearchInput {
  query: string;
  narrowed: boolean;
  /** The one that asks first; the others have at least one entry each. */
  places: ProjectSearchPlace[];
  /** Others with entries that are not among the places, and how many entries they have. */
  left: { coordinators: number; entries: number };
}

function placeHeading({ coordinator, total }: ProjectSearchPlace): string {
  if (!coordinator) return `This Coordinator: ${total}`;
  const { id, title, ended } = coordinator;
  return `${id} ${title === null ? '(untitled)' : `"${title}"`} (${ended === null ? 'open' : 'ended ' + ended}): ${total}`;
}

function leftText({ coordinators: count, entries: matches }: ProjectSearchInput['left']): string {
  const more = count === 1 ? '1 more Coordinator has' : `${count} more Coordinators have`;
  return `${more} ${entries(matches)}. Narrow the search to see them.`;
}

export function composeProjectSearch(input: ProjectSearchInput): string {
  const { query, places, left } = input;
  const total = places.reduce((sum, place) => sum + place.total, left.entries);
  if (!total) return noneText(query, ' in this project', input.narrowed, false);
  const count = places.filter((place) => place.total).length + left.coordinators;
  return [
    `${quoted(query)} in this project: ${entries(total)} in ${coordinators(count)}.`,
    "ROUTER is each Coordinator's own Router; unnamed tool calls are its calls. In tools write entry 12 as E:12, with coordinator set to the ID above it unless it is in this Coordinator.",
    ...places.flatMap((place) => [placeHeading(place), ...place.lines.map(threadEntry)]),
    ...(left.coordinators ? [leftText(left)] : []),
    'For more from one of them, search with its coordinator ID instead of project.',
  ].join('\n');
}
