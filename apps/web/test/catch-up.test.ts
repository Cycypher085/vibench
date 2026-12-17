import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCatchUp } from '../src/lib/catch-up.ts';

// Reading again without a push having said so (kb/plans/coordinator/first-ui.md「粗刷新」6).

function fakePage() {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const show = (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { page, show };
}

describe('startCatchUp：回到前台立即补读，看得见时低频补读', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('看得见时每到间隔读一次；藏起来停下；回来立即读一次，再按间隔读', () => {
    const { page, show } = fakePage();
    const run = vi.fn();
    startCatchUp({ run, intervalMs: 30_000, page });
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(90_000);
    expect(run).toHaveBeenCalledTimes(3);
    show('hidden');
    vi.advanceTimersByTime(300_000);
    expect(run).toHaveBeenCalledTimes(3);
    show('visible');
    expect(run).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(29_999);
    expect(run).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('打开时藏着就不计时；版本闸门停着时不读；停掉之后不再读', () => {
    const { page, show } = fakePage();
    page.visibilityState = 'hidden';
    let allowed = false;
    const run = vi.fn();
    const stop = startCatchUp({ run, intervalMs: 1000, page, allowed: () => allowed });
    vi.advanceTimersByTime(5000);
    show('visible');
    vi.advanceTimersByTime(5000);
    expect(run).not.toHaveBeenCalled();
    allowed = true;
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
    stop();
    show('visible');
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
