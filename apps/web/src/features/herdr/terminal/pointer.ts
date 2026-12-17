import type { HerdrTerminalSize } from '@vibench/http';

/** rect is the transformed xterm screen, so both zoom and pan are already accounted for. */
export function terminalCell(
  x: number,
  y: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  size: HerdrTerminalSize,
) {
  return {
    column: Math.max(0, Math.min(size.cols - 1, Math.floor(((x - rect.left) / Math.max(1, rect.width)) * size.cols))),
    row: Math.max(0, Math.min(size.rows - 1, Math.floor(((y - rect.top) / Math.max(1, rect.height)) * size.rows))),
  };
}

export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

export function zoomAt(before: Zoom, factor: number, x: number, y: number): Zoom {
  const scale = Math.max(1, Math.min(4, before.scale * factor));
  if (scale === 1) return { scale, x: 0, y: 0 };
  const change = scale / before.scale;
  return { scale, x: x - (x - before.x) * change, y: y - (y - before.y) * change };
}
