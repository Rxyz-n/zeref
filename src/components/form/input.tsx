// Adapted from shadcn/ui Input, restyled as a macOS text field (zinc + iris, dark only).
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export const inputVariants = cva(
  // Text fields show the focus ring whenever focused (not only keyboard focus),
  // instantly with no transition. Caret and selection follow the accent color.
  "w-full min-w-0 cursor-text rounded-md text-zinc-100 caret-iris-400 outline-none selection:bg-iris-500/40 placeholder:text-zinc-400 focus:ring-3 focus:ring-iris-400 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-red-500/60",
  {
    variants: {
      variant: {
        // Inset well, darker than the panel it sits on.
        default: "border border-zinc-700 bg-zinc-900",
        // Borderless field for toolbars (zinc-800): hover one step lighter,
        // sinks into a well while editing.
        ghost: "bg-transparent hover:bg-zinc-700 focus:bg-zinc-900",
      },
      size: {
        sm: "h-6 px-1.5 text-[0.6875rem]",
        default: "h-7 px-2 text-[0.8125rem]",
        lg: "h-8 px-3 text-[0.8125rem]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export type InputProps = Omit<ComponentProps<"input">, "size"> &
  VariantProps<typeof inputVariants>;

export function Input({
  className,
  variant,
  size,
  type = "text",
  ...props
}: InputProps) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(inputVariants({ variant, size, className }))}
      {...props}
    />
  );
}
