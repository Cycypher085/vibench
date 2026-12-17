import { cn } from 'cn';
import { useMemo } from 'react';
import { encode } from 'uqr';

/** Light modules around the code, as the QR standard asks, so that a phone finds its edges. */
const QUIET = 4;

/**
 * A QR code drawn as one SVG path of square modules. Black on white in both themes: a phone's camera
 * reads dark modules on a light ground, so the code keeps its own colours whatever the theme.
 */
export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 0 });
    return { size: qr.size + QUIET * 2, path: modulesPath(qr.data) };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn('block rounded-sm bg-white text-black', className)}
    >
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="currentColor" />
    </svg>
  );
}

/** Every dark module as a 1×1 square, offset by the quiet zone. */
function modulesPath(data: boolean[][]): string {
  const parts: string[] = [];
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x + QUIET} ${y + QUIET}h1v1h-1z`);
    }),
  );
  return parts.join('');
}
