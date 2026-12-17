import type { HerdrTerminalSize } from '@vibench/http';

/** Default monospace metrics; TerminalView supplies the measured cell ratio once xterm opens. */
export function terminalSize(
  width: number,
  height: number,
  original?: HerdrTerminalSize,
  ratio = 0.6,
  lineRatio = 1.2,
) {
  const minimum = Math.min(62, original?.cols ?? 62);
  const fontSize = snapFontSize(Math.min(14, Math.max(1, width) / (minimum * ratio)), ratio);
  return {
    fontSize,
    cols: Math.min(original?.cols ?? Infinity, Math.max(minimum, Math.floor(width / (fontSize * ratio)))),
    rows: Math.min(original?.rows ?? Infinity, Math.max(1, Math.floor(height / (fontSize * lineRatio)))),
  };
}

/** WebKit shifts text between differently styled spans when cell widths are fractional. */
export function snapFontSize(fontSize: number, ratio: number): number {
  return Math.max(1, Math.floor(fontSize * ratio)) / ratio;
}
