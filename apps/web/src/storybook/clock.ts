import type { World } from './fake-server.ts';

// A story that reads 今天 or a day's date (今天结束, a session's start with its date on another day)
// reads otherwise just after midnight: its world was made a few minutes before the story opens, so on
// the day before. Such a story opens at noon instead, whenever the stories run: atNoon moves its
// world's times and noonClock the page's clock by the same amount, from when the stories were loaded
// to noon that day. What was 15 minutes ago still is, and on the same day.
//
//   parameters: { world: atNoon(homeOverview()) },
//   beforeEach: noonClock,

const NativeDate = Date;
/** From when the stories were loaded to noon that day: up to 12 hours either way. */
const NOON_SHIFT = new NativeDate().setHours(12, 0, 0, 0) - NativeDate.now();

const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

/** The story's world with each of its times (an ISO string anywhere in it) moved by NOON_SHIFT. */
export function atNoon(world: World): World {
  return moved(world);
}

function moved<T>(value: T): T {
  if (typeof value === 'string') {
    return (ISO_TIME.test(value) ? new NativeDate(NativeDate.parse(value) + NOON_SHIFT).toISOString() : value) as T;
  }
  if (Array.isArray(value)) return value.map(moved) as T;
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, moved(each)])) as T;
  }
  return value;
}

/**
 * A story's beforeEach, with atNoon on its world: Date.now() and new Date() run NOON_SHIFT ahead
 * until the next story opens. A Date given its time, Date.parse and instanceof Date are as before.
 */
export function noonClock(): () => void {
  globalThis.Date = new Proxy(NativeDate, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length > 0 ? args : [target.now() + NOON_SHIFT], newTarget),
    apply: (target) => new target(target.now() + NOON_SHIFT).toString(),
    get: (target, key, receiver) => (key === 'now' ? () => target.now() + NOON_SHIFT : Reflect.get(target, key, receiver)),
  });
  return () => {
    globalThis.Date = NativeDate;
  };
}
