import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Direction = 'dispatcher' | 'server';

export interface Fixture {
  name: string;
  direction: Direction;
  message: unknown;
}

const FIXTURES_DIR = join(import.meta.dirname, '..', 'fixtures');

// The start of the file name is the message kind, which decides who sends it. The sessions.* messages of
// v26 go both ways, so theirs is the longest of these that the name starts with.
const DIRECTION_BY_KIND: Record<string, Direction> = {
  herdr: 'dispatcher',
  monitor: 'dispatcher',
  claude: 'dispatcher',
  hello: 'dispatcher',
  result: 'dispatcher',
  welcome: 'server',
  command: 'server',
  'sessions.replica': 'dispatcher',
  'sessions.replica.ack': 'server',
  'sessions.event': 'dispatcher',
  'sessions.event.ack': 'server',
  'sessions.synced': 'dispatcher',
  'sessions.claude_api': 'server',
  'sessions.claude_api.request': 'dispatcher',
};

function directionOf(file: string): Direction | undefined {
  const segments = file.split('.');
  for (let length = segments.length - 1; length > 0; length--) {
    const direction = DIRECTION_BY_KIND[segments.slice(0, length).join('.')];
    if (direction) return direction;
  }
  return undefined;
}

export function loadFixtures(group: 'valid' | 'invalid'): Fixture[] {
  const dir = join(FIXTURES_DIR, group);
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => {
      const direction = directionOf(file);
      if (!direction) throw new Error(`fixture ${file} does not start with a message kind`);
      return { name: file, direction, message: JSON.parse(readFileSync(join(dir, file), 'utf8')) };
    });
}
