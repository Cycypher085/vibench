import { ChevronDown } from 'lucide-react';
import { Fragment, useId, useState } from 'react';
import { categoryLabel } from '@/components/attention-filter.tsx';
import { SignalMark } from '@/components/signals.tsx';
import type { AppearanceSettings, AttentionReason } from '@/lib/api/types.ts';
import { reasonsIn, slotChanged } from '@/lib/appearance-page.ts';
import {
  ATTENTION_CATEGORIES,
  type AttentionCategory,
  attentionHeading,
  categorySlot,
  DEFAULT_REASON_CATEGORY,
} from '@/lib/attention.ts';
import { resolveScheme, type SignalSlot, withReasonCategory } from '@/lib/signal-scheme.ts';
import { ColorButton, Section } from './parts.tsx';

/**
 * 待你处理的分类: the four categories, each its square, how many reasons are in it, its colour, and a
 * line of those reasons. 改归属 opens the category's reasons, each with a select of the four: picked,
 * the reason moves to that card at once. A reason moved says where it was by default. The categories
 * themselves cannot be added, removed or renamed.
 */
export function CategoryCards({
  settings,
  onPick,
  onSave,
}: {
  settings: AppearanceSettings;
  onPick: (slot: SignalSlot) => void;
  onSave: (next: AppearanceSettings) => void;
}) {
  const [open, setOpen] = useState<AttentionCategory | null>(null);
  return (
    <Section title="待你处理的分类" hint="分类决定待你处理的颜色和在等你的 Issue 的灯，也是首页和 Workbench 的筛选项。每个原因可以改归到别的分类。">
      <ul aria-label="待你处理的分类" className="rounded-lg border border-panel-edge bg-card">
        {ATTENTION_CATEGORIES.map(({ id }) => (
          <CategoryCard
            key={id}
            category={id}
            settings={settings}
            open={open === id}
            onToggle={() => setOpen(open === id ? null : id)}
            onPick={onPick}
            onSave={onSave}
          />
        ))}
      </ul>
    </Section>
  );
}

function CategoryCard({
  category,
  settings,
  open,
  onToggle,
  onPick,
  onSave,
}: {
  category: AttentionCategory;
  settings: AppearanceSettings;
  open: boolean;
  onToggle: () => void;
  onPick: (slot: SignalSlot) => void;
  onSave: (next: AppearanceSettings) => void;
}) {
  const id = useId();
  const slot = categorySlot(category);
  const label = categoryLabel(category);
  const reasons = reasonsIn(settings, category);
  return (
    <li aria-label={label} data-category={category} className="not-first:border-t not-first:border-rule">
      <div className="flex min-h-13 items-center gap-2.5 px-3.5 pt-2">
        <SignalMark slot={slot} className="size-3" />
        <span className="text-sm font-bold">{label}</span>
        <span aria-label={`${reasons.length} 个原因`} className="font-mono text-xs text-muted-foreground tabular">
          {reasons.length}
        </span>
        <ColorButton slot={slot} hue={resolveScheme(settings).scheme[slot]} changed={slotChanged(settings, slot)} onPress={() => onPick(slot)} />
      </div>
      <p className="pr-3.5 pb-2.5 pl-[2.375rem] text-xs leading-relaxed text-muted-foreground">
        {reasons.length === 0 && '没有原因归在这一类'}
        {reasons.map((reason, index) => (
          <Fragment key={reason}>
            {index > 0 && '、'}
            {attentionHeading(reason)}
            {moved(reason, category) && `（默认：${categoryLabel(DEFAULT_REASON_CATEGORY[reason])}）`}
          </Fragment>
        ))}
        {' · '}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={`${open ? '收起' : '改'}「${label}」的归属`}
          onClick={onToggle}
          className="-my-2 inline-flex min-h-10 items-center rounded-sm px-1 font-bold text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? '收起' : '改归属'}
        </button>
      </p>
      {open && (
        <ul id={id} aria-label={`归在「${label}」的原因`} className="mx-3.5 mb-3 rounded-md border border-rule">
          {reasons.length === 0 && <li className="px-2.5 py-2 text-xs text-muted-foreground">没有原因归在这一类</li>}
          {reasons.map((reason) => (
            <ReasonRow key={reason} reason={reason} category={category} settings={settings} onSave={onSave} />
          ))}
        </ul>
      )}
    </li>
  );
}

function moved(reason: AttentionReason, category: AttentionCategory): boolean {
  return DEFAULT_REASON_CATEGORY[reason] !== category;
}

/** A reason and the select of the category it is in, styled as a field; the default named when it was moved. */
function ReasonRow({
  reason,
  category,
  settings,
  onSave,
}: {
  reason: AttentionReason;
  category: AttentionCategory;
  settings: AppearanceSettings;
  onSave: (next: AppearanceSettings) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-center gap-2 py-1.5 pr-1.5 pl-2.5 not-first:border-t not-first:border-rule">
      <label htmlFor={id} className="min-w-0 flex-1 text-[0.8125rem] leading-snug">
        {attentionHeading(reason)}
        {moved(reason, category) && (
          <span className="block text-xs text-muted-foreground">默认：{categoryLabel(DEFAULT_REASON_CATEGORY[reason])}</span>
        )}
      </label>
      <span className={`sig-${categorySlot(category)} relative shrink-0`}>
        <SignalMark slot={categorySlot(category)} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
        <select
          id={id}
          aria-label={`${attentionHeading(reason)}的分类`}
          value={category}
          onChange={(event) => onSave(withReasonCategory(settings, reason, event.target.value as AttentionCategory))}
          className="h-11 appearance-none rounded-md border border-input bg-card pr-8 pl-7 text-base text-card-foreground shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {ATTENTION_CATEGORIES.map(({ id: option, label }) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      </span>
    </li>
  );
}
