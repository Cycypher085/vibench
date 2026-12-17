import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { Slot } from 'radix-ui';

// Square push buttons of a signal panel: a face with a lower lip that sinks when pressed.
const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border text-[0.9375rem] font-semibold tracking-[0.01em] whitespace-nowrap transition-[transform,box-shadow,background-color,color] duration-150 ease-out outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'border-action bg-action text-action-ink shadow-[inset_0_-2px_0_oklch(0_0_0/0.35)] hover:bg-[color-mix(in_oklch,var(--action),var(--action-ink)_10%)] active:shadow-[inset_0_1px_0_oklch(0_0_0/0.35)]',
        secondary:
          'border-input bg-secondary text-secondary-foreground shadow-[inset_0_-2px_0_color-mix(in_oklch,var(--input)_70%,transparent)] hover:bg-accent active:shadow-[inset_0_1px_0_color-mix(in_oklch,var(--input)_70%,transparent)]',
        outline: 'border-input bg-transparent text-foreground hover:bg-secondary',
        danger:
          'border-[color-mix(in_oklch,var(--danger-fill),black_18%)] bg-danger-fill text-white shadow-[inset_0_-2px_0_oklch(0_0_0/0.28)] hover:bg-[color-mix(in_oklch,var(--danger-fill),black_8%)] active:shadow-[inset_0_1px_0_oklch(0_0_0/0.28)]',
        destructive:
          'border-transparent bg-danger-ground text-danger-ink hover:bg-[color-mix(in_oklch,var(--danger-ground),var(--danger-ink)_8%)]',
        ghost: 'border-transparent bg-transparent text-foreground hover:bg-accent',
        link: 'h-auto border-transparent px-0 text-foreground underline decoration-input underline-offset-4 hover:decoration-foreground active:translate-y-0',
      },
      size: {
        default: 'h-10 px-3.5',
        xs: "h-7 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 px-2.5 text-sm [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-11 px-4 text-base',
        icon: 'size-10',
        'icon-xs': "size-7 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8',
        'icon-lg': 'size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button };
