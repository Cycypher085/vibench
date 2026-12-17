import { Link } from 'react-router';
import { useHomePath } from '@/components/app-header.tsx';
import { Page, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <>
      <TopBar crumbs={[{ label: '找不到页面' }]} />
      <Page>
        <p className="text-muted-foreground">地址不对，或者它指向的东西已经不在了。</p>
        <Button asChild variant="secondary" className="mt-4">
          <Link to={useHomePath()}>回到首页</Link>
        </Button>
      </Page>
    </>
  );
}
