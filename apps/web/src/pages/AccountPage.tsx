import { Page, TopBar } from '@/components/panel.tsx';
import { CliClientSection } from '@/features/account/CliClientSection.tsx';
import { NotificationSection } from '@/features/account/NotificationSection.tsx';
import { PasskeySection } from '@/features/account/PasskeySection.tsx';

/**
 * 账号: reached from the user's name in the menu, on a phone and a desktop alike. It lays out the
 * account's sections, one under the other: the passkeys, the command-line clients, and under them
 * the devices that get notifications.
 */
export function AccountPage() {
  return (
    <>
      <TopBar crumbs={[{ label: '账号' }]} />
      <Page className="space-y-6">
        <PasskeySection />
        <CliClientSection />
        <NotificationSection />
      </Page>
    </>
  );
}
