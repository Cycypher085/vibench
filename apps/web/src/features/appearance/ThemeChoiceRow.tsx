import { useTheme } from '@/app/theme.tsx';
import { THEMES } from '@/components/app-header.tsx';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { ThemeChoice } from '@/lib/theme.ts';
import { Section } from './parts.tsx';

/** 明暗: the same theme choice as the menu's 外观 (kept in this browser, not on the account). */
export function ThemeChoiceRow() {
  const { choice, setChoice } = useTheme();
  return (
    <Section title="明暗" hint="只影响这台设备。">
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={0}
        value={choice}
        onValueChange={(value) => value && setChoice(value as ThemeChoice)}
        aria-label="明暗"
        className="w-full bg-secondary"
      >
        {THEMES.map(({ value, label, Icon }) => (
          <ToggleGroupItem key={value} value={value} className="h-10 flex-1 gap-1.5 text-sm">
            <Icon />
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Section>
  );
}
