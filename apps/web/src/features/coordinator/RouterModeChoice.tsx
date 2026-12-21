import { ITEM_NAMES, NOTIFY_OPTIONS, MESSAGES_OPTIONS } from '../../lib/start-preference.ts';
import { useId } from 'react';
import type { CoordinatorRouterMode } from '../../lib/api/types.ts';
import { ROUTER_MODES } from '../../lib/coordinator-lifecycle.ts';

// The phone's new menu (CoordinatorHomePage). It picks the project last, so it cannot say what the config
// file holds: 按配置文件 is a choice of its own here, unlike in the Deck's options (StartOptions.tsx).

export function FeatureChoice({
  item,
  value,
  onChange,
  disabled,
}: {
  item: 'notify' | 'messages';
  value?: boolean;
  onChange: (value?: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-wrap items-center gap-2">
      {ITEM_NAMES[item]}
      <select
        className="rounded-md border border-input bg-card p-1"
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value === 'true')}
      >
        <option value="">按配置文件</option>
        {(item === 'notify' ? NOTIFY_OPTIONS : MESSAGES_OPTIONS).map(([v, label]) => (
          <option key={String(v)} value={String(v)}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function RouterModeChoice({
  value,
  onChange,
  disabled = false,
}: {
  value?: CoordinatorRouterMode;
  onChange: (mode?: CoordinatorRouterMode) => void;
  disabled?: boolean;
}) {
  const modes = [{ value: undefined, label: '按配置文件', detail: '' }, ...ROUTER_MODES];
  const name = useId();
  const caption = useId();
  return (
    <div role="radiogroup" aria-labelledby={caption} className="space-y-1.5 text-sm">
      <p id={caption} className="font-semibold">
        Coordinator 能不能读项目
      </p>
      {modes.map((mode) => (
        <label key={mode.value ?? 'file'} className="flex cursor-pointer items-start gap-2">
          <input
            type="radio"
            name={name}
            className="mt-1"
            value={mode.value}
            checked={value === mode.value}
            disabled={disabled}
            onChange={() => onChange(mode.value)}
          />
          <span>
            <span className="block">{mode.label}</span>
            <span className="block text-xs leading-5 text-muted-foreground">{mode.detail}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
