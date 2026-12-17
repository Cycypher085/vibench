import { cn } from 'cn';
import { Info } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Label } from './ui/label';

/** The id of a field's note: the field may name it in its aria-describedby, open or not. */
export const fieldInfoId = (fieldId: string) => `${fieldId}-info`;

/**
 * A field's label, and with `info` the ⓘ after it that opens the field's note in place, between the
 * label and the field (DESIGN.md「FieldInfo」): pressed in while open, closed again by the same key,
 * never by hover. For what is too long to stand under the field and is only looked up now and then;
 * what the user must know before filling the field in stays under it.
 */
export function FieldLabel({
  htmlFor,
  info,
  infoLabel,
  className,
  children,
}: {
  htmlFor: string;
  info?: ReactNode;
  /** The key's name for the screen reader; 「<label>的说明」 by default. */
  infoLabel?: string;
  className?: string;
  children: string;
}) {
  const [open, setOpen] = useState(false);
  const label = (
    <Label htmlFor={htmlFor} className={className}>
      {children}
    </Label>
  );
  if (info === undefined) return label;
  const noteId = fieldInfoId(htmlFor);
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        {label}
        {/* 40px to press, 28px to see: the label's row keeps its height. */}
        <button
          type="button"
          aria-label={infoLabel ?? `${children}的说明`}
          aria-expanded={open}
          aria-controls={noteId}
          onClick={() => setOpen((held) => !held)}
          className="group -my-2.5 ml-0.5 grid size-10 shrink-0 place-items-center rounded-md outline-none"
        >
          <span
            className={cn(
              'grid size-7 place-items-center rounded-md text-muted-foreground group-focus-visible:outline-2 group-focus-visible:outline-ring',
              open ? 'pressed-in' : 'group-hover:bg-secondary group-hover:text-foreground',
            )}
          >
            <Info className="size-4" />
          </span>
        </button>
      </div>
      {open && (
        <div
          id={noteId}
          className="rounded-lg border border-panel-edge bg-secondary px-3 py-2 text-[0.8125rem] leading-relaxed text-foreground [&_li]:marker:text-muted-foreground [&_ul]:list-[square] [&_ul]:space-y-0.5 [&_ul]:pl-4"
        >
          {info}
        </div>
      )}
    </div>
  );
}
