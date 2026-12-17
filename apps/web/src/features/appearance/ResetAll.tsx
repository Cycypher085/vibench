import { useState } from 'react';
import { CautionBox } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import type { AppearanceSettings } from '@/lib/api/types.ts';
import { canResetAll, resetQuestion } from '@/lib/appearance-page.ts';

/**
 * 全部恢复默认: back to 信号楼 and the default grouping (the theme stays), asked first in place,
 * saying how many colours and reasons go back. Nothing to do (信号楼, nothing changed): it cannot be pressed.
 */
export function ResetAll({ settings, onReset }: { settings: AppearanceSettings; onReset: () => void }) {
  const [asking, setAsking] = useState(false);
  const can = canResetAll(settings);
  return (
    <section aria-label="全部恢复默认" className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        disabled={!can}
        aria-expanded={asking && can}
        onClick={() => setAsking(true)}
        className="h-11 w-full border-dashed bg-transparent"
      >
        全部恢复默认
      </Button>
      {asking && can && (
        <CautionBox>
          <p>{resetQuestion(settings)}</p>
          <div className="mt-2.5 flex gap-2">
            <Button
              type="button"
              onClick={() => {
                setAsking(false);
                onReset();
              }}
            >
              恢复默认
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
      <p className="text-center text-[0.8125rem] text-muted-foreground">只恢复颜色和分类归属，明暗不变。</p>
    </section>
  );
}
