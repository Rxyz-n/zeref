// Adapted from shadcn/ui InputGroup, restyled as a macOS text field (zinc +
// iris, dark only). The group draws the field; the input inside is bare, so
// units, icons and small buttons sit inside the same well.
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, MouseEvent } from "react";

import { cn } from "@/lib/cn";

// Sized like Input. The ring shows whenever the input is focused (not when a
// button inside is), instantly with no transition.
export const inputGroupVariants = cva(
  "flex w-full min-w-0 cursor-text items-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-100 has-[[data-slot=input-group-control]:focus]:ring-3 has-[[data-slot=input-group-control]:focus]:ring-iris-400 has-[[data-slot=input-group-control]:disabled]:pointer-events-none has-[[data-slot=input-group-control]:disabled]:opacity-50 has-[[data-slot=input-group-control][aria-invalid=true]]:ring-2 has-[[data-slot=input-group-control][aria-invalid=true]]:ring-red-500/60",
  {
    variants: {
      size: {
        sm: "h-6 gap-1 px-1.5 text-[0.6875rem] [&_svg:not([class*='size-'])]:size-3.5",
        default:
          "h-7 gap-1.5 px-2 text-[0.8125rem] [&_svg:not([class*='size-'])]:size-4",
        lg: "h-8 gap-1.5 px-3 text-[0.8125rem] [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

export function InputGroup({
  className,
  size,
  onMouseDown,
  ...props
}: ComponentProps<"div"> & VariantProps<typeof inputGroupVariants>) {
  // Pressing anywhere outside the input or a button focuses the input, on
  // press rather than release. preventDefault keeps an already focused input
  // from blurring (and committing) in between.
  const focusInput = (e: MouseEvent<HTMLDivElement>) => {
    onMouseDown?.(e);
    if (e.defaultPrevented) return;
    if ((e.target as HTMLElement).closest("input, button")) return;
    e.preventDefault();
    e.currentTarget
      .querySelector<HTMLInputElement>("[data-slot=input-group-control]")
      ?.focus();
  };

  return (
    <div
      data-slot="input-group"
      role="group"
      className={cn(inputGroupVariants({ size, className }))}
      onMouseDown={focusInput}
      {...props}
    />
  );
}

export function InputGroupInput({
  className,
  type = "text",
  ...props
}: ComponentProps<"input">) {
  return (
    <input
      data-slot="input-group-control"
      type={type}
      className={cn(
        "h-full w-full min-w-0 flex-1 bg-transparent text-zinc-100 caret-iris-400 outline-none selection:bg-iris-500/40 placeholder:text-zinc-400",
        className,
      )}
      {...props}
    />
  );
}

// Muted text or icon beside the input, such as a unit or a search glyph.
// An addon holding a button hugs the field's edge.
export function InputGroupAddon({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group-addon"
      className={cn(
        "flex shrink-0 items-center gap-1 whitespace-nowrap text-zinc-400 select-none first:has-[>button]:-ml-1 last:has-[>button]:-mr-1",
        className,
      )}
      {...props}
    />
  );
}

// Small borderless button inside the field, such as clear or eyedropper.
// 20px visual, extended to a 28px hit area. Radius is concentric with the
// field: rounded-md (6px) - 4px inset = rounded-xs (2px).
export function InputGroupButton({
  className,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      data-slot="input-group-button"
      type={type}
      className={cn(
        "relative inline-flex size-5 shrink-0 cursor-default items-center justify-center rounded-xs text-zinc-400 outline-none after:absolute after:-inset-1 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:ring-3 focus-visible:ring-iris-400 active:bg-zinc-700 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none",
        className,
      )}
      {...props}
    />
  );
}
