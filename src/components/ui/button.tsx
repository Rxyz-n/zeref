// Adapted from shadcn/ui Button, restyled with zinc + iris (dark only).
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

const buttonStyles = cva(
  "inline-flex shrink-0 cursor-default items-center justify-center gap-2 whitespace-nowrap rounded-md text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-iris-400 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-red-500/60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      // Shape of the button; `tone` picks its colors.
      variant: {
        solid: "",
        outline: "border bg-zinc-800",
        ghost: "",
        link: "cursor-pointer underline-offset-4 hover:underline",
      },
      tone: {
        primary: "",
        secondary: "",
        destructive: "",
      },
      size: {
        default:
          "h-7 px-3 has-[>svg]:px-2 [&_svg:not([class*='size-'])]:size-4",
        // 24px visual, extended to a 28px hit area.
        sm: "relative h-6 gap-1.5 px-2 text-[0.6875rem] after:absolute after:-inset-0.5 has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-8 px-4 has-[>svg]:px-3",
        xl: "h-9 px-5 text-[0.8125rem] has-[>svg]:px-4",
        "2xl": "h-10 px-6 text-[0.9375rem] has-[>svg]:px-5",
        icon: "size-7 [&_svg:not([class*='size-'])]:size-4",
      },
    },
    // Filled and bordered buttons darken while pressed; only borderless ones
    // (ghost) get a hover background, one step lighter than the zinc-800
    // panels and dialogs they sit on.
    compoundVariants: [
      {
        variant: "solid",
        tone: "primary",
        className: "bg-iris-600 text-iris-50 active:bg-iris-700",
      },
      {
        variant: "solid",
        tone: "secondary",
        className: "bg-zinc-700 text-zinc-100 active:bg-zinc-600",
      },
      {
        variant: "solid",
        tone: "destructive",
        className: "bg-red-700 text-red-50 active:bg-red-800",
      },
      {
        variant: "outline",
        tone: "primary",
        className: "border-iris-400 text-iris-400 active:bg-iris-500/15",
      },
      {
        variant: "outline",
        tone: "secondary",
        className: "border-zinc-700 text-zinc-100 active:bg-zinc-700",
      },
      {
        variant: "outline",
        tone: "destructive",
        className: "border-red-500/60 text-red-400 active:bg-red-500/15",
      },
      {
        variant: "ghost",
        tone: "primary",
        className: "text-iris-400 hover:bg-iris-500/15 active:bg-iris-500/25",
      },
      {
        variant: "ghost",
        tone: "secondary",
        className: "text-zinc-100 hover:bg-zinc-700 active:bg-zinc-600",
      },
      {
        variant: "ghost",
        tone: "destructive",
        className: "text-red-400 hover:bg-red-500/15 active:bg-red-500/25",
      },
      { variant: "link", tone: "primary", className: "text-iris-400" },
      { variant: "link", tone: "secondary", className: "text-zinc-100" },
      { variant: "link", tone: "destructive", className: "text-red-400" },
    ],
    defaultVariants: {
      variant: "solid",
      size: "default",
    },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonStyles>;

// Without a `tone`, solid and link buttons are primary (iris), outline and
// ghost buttons are secondary (neutral).
export function buttonVariants({
  variant,
  tone,
  ...props
}: Parameters<typeof buttonStyles>[0] = {}) {
  tone ??=
    variant === "outline" || variant === "ghost" ? "secondary" : "primary";
  return buttonStyles({ variant, tone, ...props });
}

export type ButtonProps = ComponentProps<"button"> &
  ButtonVariantProps & {
    asChild?: boolean;
  };

export function Button({
  className,
  variant,
  tone,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, tone, size, className }))}
      {...props}
    />
  );
}
