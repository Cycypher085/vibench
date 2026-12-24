import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/copy-text.ts';
import { type Opening, STALL_MS } from '@/lib/page-timing.ts';
import { recordExport } from '@/lib/traffic-recorder.ts';
import { WEB_BUILD } from '@/lib/web-build.ts';
import { recorder } from './runtime.ts';

/**
 * The traffic recorder's corner (lib/traffic-recorder.ts), only while it records: how the page opened and how
 * often it stood still, how long it has recorded, 导出记录 (copies the summary as JSON and shows it, for when
 * copying is refused) and 重新开始. Fixed in the bottom left corner over the page, so no page's layout changes.
 */
export function TrafficRecorderPanel() {
  if (!recorder.on) return null;
  return <RecorderCorner />;
}

function RecorderCorner() {
  const [, tick] = useState(0);
  const [exported, setExported] = useState<{ json: string; copied: boolean } | null>(null);
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const { opening, stalls } = recorder.timing;
  const exportNow = async () => {
    const json = JSON.stringify(
      recordExport(recorder.summary(), {
        mode: WEB_BUILD.mode,
        build: WEB_BUILD.build,
        page: window.location.pathname + window.location.search,
        userAgent: navigator.userAgent,
        exportedAt: new Date(),
      }),
      null,
      2,
    );
    const copied = await copyText(json).then(
      () => true,
      () => false,
    );
    setExported({ json, copied });
  };

  return (
    <section
      aria-label="流量记录"
      className="fixed bottom-2 left-2 z-50 flex max-w-[calc(100vw-1rem)] flex-col gap-1.5 rounded-md border border-panel-edge bg-background p-1.5 text-xs shadow-md"
    >
      {exported && (
        <>
          <p>{exported.copied ? '已复制到剪贴板' : '没能复制：在下面全选后复制'}</p>
          <textarea
            aria-label="记录的 JSON"
            readOnly
            rows={6}
            className="w-72 max-w-full rounded border border-input bg-secondary p-1 font-mono text-[11px]"
            value={exported.json}
            onFocus={(event) => event.currentTarget.select()}
          />
        </>
      )}
      <div className="tabular-nums">
        <p>打开页面：{openingWords(opening)}</p>
        {opening.hidden && <p>内容出现之前页面到过后台，这几个时间不准</p>}
        <p>
          卡住 {STALL_MS / 1000} 秒以上：{stalls.count} 次{stalls.count > 0 && `，最长 ${seconds(stalls.longestMs)}`}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="tabular-nums">记录中 {elapsed(performance.now() - recorder.recorded().startedAt)}</span>
        <Button size="xs" variant="secondary" onClick={() => void exportNow()}>
          导出记录
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            recorder.reset();
            setExported(null);
          }}
        >
          重新开始
        </Button>
        {exported && (
          <Button size="xs" variant="ghost" onClick={() => setExported(null)}>
            收起
          </Button>
        )}
      </div>
    </section>
  );
}

/** Each stage from the start of the page; one not reached is said so, not left out. */
function openingWords({ paintMs, pushMs, contentMs }: Opening): string {
  const stage = (name: string, ms: number | null) => `${name} ${ms === null ? '还没有' : seconds(ms)}`;
  return [stage('首次绘制', paintMs), stage('推送就绪', pushMs), stage('内容出现', contentMs)].join('，');
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} 秒`;
}

/** m:ss */
function elapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
