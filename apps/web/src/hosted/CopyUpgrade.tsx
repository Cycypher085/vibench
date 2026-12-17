import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { UPGRADE_COMMAND } from '@/lib/connection/version-notice.ts';

export function CopyUpgrade() {
  const [label, setLabel] = useState('复制命令');
  async function copy() {
    try {
      await navigator.clipboard.writeText(UPGRADE_COMMAND);
      setLabel('已复制');
    } catch {
      setLabel('复制失败，请手动复制');
    }
  }
  return (
    <Button type="button" variant="secondary" className="mr-2" onClick={copy}>
      {label}
    </Button>
  );
}
