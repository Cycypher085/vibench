import { useAppearance, useSaveAppearance } from '@/app/queries.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { ApiFault, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { AppearanceSettingsForm } from '@/features/appearance/AppearanceSettings.tsx';
import { Sample } from '@/features/appearance/Sample.tsx';
import { ThemeChoiceRow } from '@/features/appearance/ThemeChoiceRow.tsx';
import { saveFailure } from '@/lib/appearance-page.ts';

/**
 * 外观 (`/appearance`, kb/plans/2026-11-10-theme-settings/appearance-settings.md): this device's theme, and the
 * account's signal colours and grouping of 待你处理, from the menu's 颜色和分类. No save button: every
 * change shows at once and is saved at once (useSaveAppearance, one for the page). A save that does
 * not hold is said at the top, and stays until dismissed or the next change. From 1024px the real
 * components' sample holds still at the right.
 */
export function AppearancePage() {
  const appearance = useAppearance();
  const save = useSaveAppearance();
  const failure = save.error ? saveFailure(save.error) : undefined;
  return (
    <>
      <TopBar crumbs={[{ label: '外观' }]} wide />
      {/* One column up to 1024px, then as wide as the home page (WIDE_PAGE) with the sample beside it. */}
      <main className="mx-auto w-full max-w-2xl px-4 pt-4 pb-16 lg:max-w-[74rem]">
        <div className="lg:grid lg:grid-cols-[minmax(0,38rem)_minmax(20rem,1fr)] lg:items-start lg:gap-8">
          <div className="min-w-0 space-y-7">
            {failure && (
              <div className="sticky top-[calc(var(--top-banners-height,0px)+env(safe-area-inset-top)+3.25rem)] z-20 -mx-1 bg-background px-1 pb-1">
                <NoticeLine notice={failure} onDismiss={() => save.reset()} />
              </div>
            )}
            <ThemeChoiceRow />
            {appearance.isPending ? (
              <RowsSkeleton rows={4} />
            ) : appearance.error ? (
              <ApiFault error={appearance.error} title="读不到颜色和分类">
                <Button variant="secondary" onClick={() => void appearance.refetch()}>
                  再试一次
                </Button>
              </ApiFault>
            ) : (
              <AppearanceSettingsForm
                settings={appearance.data.settings}
                failure={failure}
                onSave={(next) => save.mutate(next)}
                onDismissFailure={() => save.reset()}
              />
            )}
          </div>
          <aside className="max-lg:hidden lg:sticky lg:top-[calc(var(--top-banners-height,0px)+env(safe-area-inset-top)+4.25rem)]">{appearance.data && <Sample settings={appearance.data.settings} />}</aside>
        </div>
      </main>
    </>
  );
}
