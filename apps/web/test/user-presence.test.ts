import { describe, expect, it, vi } from 'vitest';
import { PRESENCE_MS, present, watchPresence, reportActivity } from '../src/lib/user-presence.ts';

// Whether the user is at the desktop page (kb/plans/2026-12-14-coordinator-walkthrough-fixes/desktop-read-position.md):
// the page in front, the window focused, something done within PRESENCE_MS. Time, focus, the page and the
// window are all given, never the real ones.

describe('present', () => {
  const at = { visible: true, focused: true, lastActivity: 1_000 };

  it('needs all three: in front, focused, done something lately', () => {
    expect(present(at, 1_000)).toBe(true);
    expect(present({ ...at, visible: false }, 1_000)).toBe(false);
    expect(present({ ...at, focused: false }, 1_000)).toBe(false);
    expect(present(at, 1_000 + PRESENCE_MS + 1)).toBe(false);
  });

  it('exactly PRESENCE_MS still counts, one millisecond more does not', () => {
    expect(PRESENCE_MS).toBe(60_000);
    expect(present(at, 1_000 + PRESENCE_MS)).toBe(true);
    expect(present(at, 1_000 + PRESENCE_MS + 1)).toBe(false);
  });

  it('never having done anything is never present', () => {
    expect(present({ ...at, lastActivity: Number.NEGATIVE_INFINITY }, 0)).toBe(false);
  });
});

function fakeSources(start: { visible?: boolean; focused?: boolean } = {}) {
  const clock = { t: 10_000 };
  const state = { focused: start.focused ?? true };
  const page = Object.assign(new EventTarget(), {
    visibilityState: ((start.visible ?? true) ? 'visible' : 'hidden') as DocumentVisibilityState,
  });
  const win = new EventTarget();
  const calls = { back: 0, acted: 0 };
  const watcher = watchPresence(
    { now: () => clock.t, focused: () => state.focused, page, win },
    { back: () => calls.back++, acted: () => calls.acted++ },
  );
  return {
    watcher,
    sources: { now: () => clock.t, focused: () => state.focused, page, win },
    calls,
    advance: (ms: number) => {
      clock.t += ms;
    },
    on: (type: string, init: Record<string, number> = {}) => page.dispatchEvent(Object.assign(new Event(type), init)),
    show: (state: DocumentVisibilityState) => {
      page.visibilityState = state;
      page.dispatchEvent(new Event('visibilitychange'));
    },
    focus: () => {
      state.focused = true;
      win.dispatchEvent(new Event('focus'));
    },
    blur: () => {
      state.focused = false;
      win.dispatchEvent(new Event('blur'));
    },
  };
}

it('reports actual foreground input immediately and the latest intervening input once at 15s', () => {
  vi.useFakeTimers();
  try {
    const page = fakeSources();
    const advance = (ms: number) => {
      page.advance(ms);
      vi.advanceTimersByTime(ms);
    };
    const sent: number[] = [];
    let online = true;
    const stop = reportActivity(
      page.sources,
      () => online,
      (idle) => sent.push(idle),
    );
    page.on('scroll');
    page.on('pointermove');
    page.blur();
    page.on('keydown');
    page.focus();
    page.show('hidden');
    page.on('pointerdown');
    page.show('visible');
    advance(16000);
    expect(sent).toEqual([]);
    page.on('pointermove', { movementX: 1 });
    advance(3000);
    page.on('wheel');
    advance(2000);
    page.on('touchstart');
    advance(9999);
    expect(sent).toEqual([0]);
    advance(1);
    expect(sent).toEqual([0, 10000]);
    advance(15000);
    page.on('keydown');
    expect(sent).toEqual([0, 10000, 0]);
    page.on('wheel');
    page.blur();
    advance(15000);
    page.focus();
    online = false;
    page.on('pointerdown');
    online = true;
    advance(15000);
    expect(sent).toHaveLength(3);
    page.on('pointerdown');
    page.on('wheel');
    stop();
    advance(15000);
    page.on('keydown');
    expect(sent).toEqual([0, 10000, 0, 0]);
  } finally {
    vi.useRealTimers();
  }
});

describe('watchPresence', () => {
  it('opening a page in front and focused counts as having done something', () => {
    const { watcher, advance } = fakeSources();
    expect(watcher.present()).toBe(true);
    advance(PRESENCE_MS);
    expect(watcher.present()).toBe(true);
    advance(1);
    expect(watcher.present()).toBe(false);
  });

  it('opening a page hidden or unfocused does not, until the user does something', () => {
    for (const start of [{ visible: false }, { focused: false }]) {
      const { watcher, calls, on, show, focus } = fakeSources(start);
      expect(watcher.present()).toBe(false);
      if (start.visible === false) show('visible');
      else focus();
      expect(watcher.present()).toBe(true);
      expect(calls.back).toBe(1);
      on('pointermove', { movementX: 3 });
      expect(calls.back).toBe(1);
    }
  });

  it('focus coming back after more than PRESENCE_MS is the user back, without anything else done', () => {
    const { watcher, calls, advance, blur, focus } = fakeSources();
    blur();
    expect(watcher.present()).toBe(false);
    advance(PRESENCE_MS + 1);
    focus();
    expect(watcher.present()).toBe(true);
    expect(calls).toEqual({ back: 1, acted: 0 });
  });

  it('focus coming back soon after is also the user back: the window was not theirs meanwhile', () => {
    const { watcher, calls, advance, blur, focus } = fakeSources();
    blur();
    advance(5_000);
    focus();
    expect(watcher.present()).toBe(true);
    expect(calls.back).toBe(1);
  });

  it('the tab shown again is the user back', () => {
    const { watcher, calls, advance, show } = fakeSources();
    show('hidden');
    expect(watcher.present()).toBe(false);
    advance(PRESENCE_MS * 3);
    show('visible');
    expect(watcher.present()).toBe(true);
    expect(calls).toEqual({ back: 1, acted: 0 });
  });

  it('the first thing done after PRESENCE_MS is the user back; doing more while there is not', () => {
    const { watcher, calls, advance, on } = fakeSources();
    advance(PRESENCE_MS + 1);
    expect(watcher.present()).toBe(false);
    on('wheel');
    expect(watcher.present()).toBe(true);
    expect(calls.back).toBe(1);
    for (const type of ['pointermove', 'wheel', 'touchstart', 'pointerdown', 'keydown']) {
      advance(1_000);
      on(type, { movementX: 1 });
    }
    expect(calls.back).toBe(1);
    expect(watcher.present()).toBe(true);
  });

  it('a click or a key press asks for another look each time; moving and wheeling do not', () => {
    const { calls, on } = fakeSources();
    on('pointermove', { movementX: 2 });
    on('wheel');
    on('touchstart');
    expect(calls.acted).toBe(0);
    on('pointerdown');
    on('keydown');
    on('keydown');
    expect(calls.acted).toBe(3);
  });

  it('a pointer that did not move (the page moved under it) is not the user', () => {
    const { watcher, calls, advance, on } = fakeSources();
    advance(PRESENCE_MS + 1);
    on('pointermove', { movementX: 0, movementY: 0 });
    expect(watcher.present()).toBe(false);
    on('pointermove', { movementX: 0, movementY: 1 });
    expect(watcher.present()).toBe(true);
    expect(calls.back).toBe(1);
  });

  it('a scroll is not the user: the Thread scrolls itself to follow what comes', () => {
    const { watcher, advance, on } = fakeSources();
    advance(PRESENCE_MS + 1);
    on('scroll');
    expect(watcher.present()).toBe(false);
  });

  it('what is done while unfocused counts once focus is back, and stop removes every listener', () => {
    const { watcher, calls, on, blur, advance } = fakeSources();
    blur();
    on('pointermove', { movementX: 4 });
    expect(watcher.present()).toBe(false);
    expect(calls.back).toBe(0);
    watcher.stop();
    advance(1);
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) on(type, { movementX: 1 });
    expect(calls).toEqual({ back: 0, acted: 0 });
  });
});
