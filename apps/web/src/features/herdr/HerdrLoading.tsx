import { ApiFault, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
export function HerdrLoading({ error, retry }: { error?: unknown; retry: () => void }) {
  return <div className="p-4">{error ? <ApiFault error={error} title="读不到 herdr"><Button variant="secondary" onClick={retry}>再试一次</Button></ApiFault> : <RowsSkeleton />}</div>;
}
