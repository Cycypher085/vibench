import { expect, it } from 'vitest';
import { terminalCell, zoomAt } from '../src/features/herdr/terminal/pointer.ts';

it('屏幕坐标按实际缩放后的屏幕元素换成 0 起始 cell，并限制到画面内', () => {
  const rect = { left: 30, top: 50, width: 620, height: 400 };
  expect(terminalCell(55, 95, rect, { cols: 62, rows: 20 })).toEqual({ column: 2, row: 2 });
  expect(terminalCell(-20, 999, rect, { cols: 62, rows: 20 })).toEqual({ column: 0, row: 19 });
  expect(terminalCell(80, 140, { ...rect, width: 1240, height: 800 }, { cols: 62, rows: 20 })).toEqual({
    column: 2,
    row: 2,
  });
});
it('捏合围绕触点缩放，回到原大小清空平移，不改终端尺寸', () => {
  expect(zoomAt({ scale: 1, x: 0, y: 0 }, 2, 100, 50)).toEqual({ scale: 2, x: -100, y: -50 });
  expect(zoomAt({ scale: 2, x: -100, y: -50 }, 0.5, 100, 50)).toEqual({ scale: 1, x: 0, y: 0 });
});
