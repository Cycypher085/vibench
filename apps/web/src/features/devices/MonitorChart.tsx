import { type PointerEvent, useState } from 'react';
import type { MonitorHistory, MonitorPoint } from '@/lib/api/types.ts';
import { formatClock } from '@/lib/format.ts';
import { chartClock, chartRuns, peak } from '@/lib/monitor.ts';
import { cn } from '@/lib/utils.ts';

// One chart of the device page, drawn by hand in SVG (kb/docs/web/devices-and-worktrees.md「变化曲线」):
// time across, a value up. Each bucket is a flat step, so a count reads as the count it was; lines break
// where the device sent no sample (chartRuns), never joined or filled with zero. The title line says the
// latest value and the highest, so nothing is only under the pointer.

const WIDTH = 1000;
const HEIGHT = 100;

export interface ChartLayer {
  label: string;
  value: (point: MonitorPoint) => number;
  /** Paint of the layer: fill and stroke classes, e.g. a slot class with fill-s-lamp. */
  className: string;
  /** The legend's swatch. */
  swatch: string;
}

export function MonitorChart({
  title,
  history,
  now,
  layers,
  stacked = false,
  format,
  reference,
  unit = 1,
  describe,
}: {
  title: string;
  history: MonitorHistory;
  now: number;
  /** Stacked: areas, bottom first. Otherwise one line each. */
  layers: ChartLayer[];
  stacked?: boolean;
  format: (value: number) => string;
  /** A level drawn across, e.g. the number of cores under the load. */
  reference?: { value: number; label: string };
  /** The scale's top is a round number of these (1024 ** 3 for memory: whole gigabytes). */
  unit?: number;
  /** What the pointed point says, e.g. "工作中 2、空闲 3". */
  describe: (point: MonitorPoint) => string;
}) {
  const [pointed, setPointed] = useState<MonitorPoint | null>(null);
  const { points, gaps, bucketMs } = history;
  const span = history.range === '24h' ? 24 * 3600_000 : 7 * 24 * 3600_000;
  const start = now - span;
  const total = (point: MonitorPoint) =>
    stacked
      ? layers.reduce((sum, layer) => sum + layer.value(point), 0)
      : Math.max(...layers.map((layer) => layer.value(point)));
  const highest = peak(points, total);
  // Room above the reference line, so that it and the scale's label stay apart.
  const top = niceCeiling(Math.max(highest ?? 0, (reference?.value ?? 0) * 1.2, stacked ? 1 : 0) / unit) * unit;
  const x = (ms: number) => ((ms - start) / span) * WIDTH;
  const y = (value: number) => HEIGHT - (value / top) * HEIGHT;
  const runs = chartRuns(points, gaps, bucketMs);
  const latest = points.at(-1);

  const step = (run: MonitorPoint[], value: (point: MonitorPoint) => number) =>
    run.flatMap((point) => {
      const from = Date.parse(point.at);
      return [
        `${x(from).toFixed(2)},${y(value(point)).toFixed(2)}`,
        `${x(from + bucketMs).toFixed(2)},${y(value(point)).toFixed(2)}`,
      ];
    });

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = start + ((event.clientX - box.left) / box.width) * span;
    let nearest: MonitorPoint | null = null;
    for (const candidate of points) {
      const middle = Date.parse(candidate.at) + bucketMs / 2;
      if (!nearest || Math.abs(middle - at) < Math.abs(Date.parse(nearest.at) + bucketMs / 2 - at)) nearest = candidate;
    }
    setPointed(nearest && Math.abs(Date.parse(nearest.at) + bucketMs / 2 - at) <= 3 * bucketMs ? nearest : null);
  };

  return (
    <figure className="space-y-1.5" aria-label={title}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs font-bold">{title}</span>
        <span className="text-xs text-muted-foreground tabular">
          {latest ? `最近 ${format(total(latest))}` : '—'}
          {highest !== null && ` · 最高 ${format(highest)}`}
          {reference && ` · ${reference.label}`}
        </span>
      </figcaption>
      <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {layers.map((layer) => (
          <span key={layer.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn('inline-block size-2.5 rounded-[2px] border', layer.swatch)} />
            {layer.label}
          </span>
        ))}
      </div>
      <div className="relative">
        <span className="absolute top-0 left-1 text-[0.6875rem] text-muted-foreground tabular">{format(top)}</span>
        <div
          className="h-24 touch-pan-y overflow-hidden rounded-md border border-panel-edge bg-secondary/50"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setPointed(null)}
        >
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            className="size-full"
            role="img"
            aria-label={`${title}：${latest ? `最近 ${format(total(latest))}` : '没有数据'}${highest !== null ? `，最高 ${format(highest)}` : ''}`}
          >
            {reference && (
              <line
                x1={0}
                x2={WIDTH}
                y1={y(reference.value)}
                y2={y(reference.value)}
                className="stroke-muted-foreground"
                strokeDasharray="6 5"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {runs.map((run) =>
              stacked
                ? layers.map((layer, index) => {
                    const below = (point: MonitorPoint) =>
                      layers.slice(0, index).reduce((sum, held) => sum + held.value(point), 0);
                    const upper = step(run, (point) => below(point) + layer.value(point));
                    const lower = step(run, below).reverse();
                    return (
                      <g key={`${run[0]!.at}-${layer.label}`} className={layer.className}>
                        <polygon points={[...upper, ...lower].join(' ')} strokeWidth={0} />
                        <polyline
                          points={upper.join(' ')}
                          fill="none"
                          strokeWidth={1.25}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  })
                : layers.map((layer) => (
                    <polyline
                      key={`${run[0]!.at}-${layer.label}`}
                      points={step(run, layer.value).join(' ')}
                      fill="none"
                      strokeWidth={1.5}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                      className={layer.className}
                    />
                  )),
            )}
            {pointed && (
              <line
                x1={x(Date.parse(pointed.at) + bucketMs / 2)}
                x2={x(Date.parse(pointed.at) + bucketMs / 2)}
                y1={0}
                y2={HEIGHT}
                className="stroke-foreground"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        </div>
      </div>
      <div className="flex justify-between text-[0.6875rem] text-muted-foreground tabular">
        <span>{history.range === '24h' ? chartClock(start, now) : dayText(start)}</span>
        <span>
          {history.range === '24h' ? chartClock(start + span / 2, now) : dayText(start + span / 2)}
        </span>
        <span>现在</span>
      </div>
      <p className="min-h-5 text-xs tabular" aria-live="polite">
        {pointed && (
          <>
            <span className="text-muted-foreground">
              {history.range === '24h'
                ? chartClock(Date.parse(pointed.at), now)
                : `${dayText(Date.parse(pointed.at))} ${formatClock(pointed.at)}`}
            </span>{' '}
            {describe(pointed)}
          </>
        )}
      </p>
    </figure>
  );
}

function dayText(ms: number): string {
  const date = new Date(ms);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** The top of the scale: 1, 2 or 5 times a power of ten, at least the value. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 2.5, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}
