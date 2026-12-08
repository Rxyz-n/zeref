// Adapted from shadcn/ui Select, restyled as a macOS pop-up button (zinc +
// iris, dark only). Like macOS, the list opens over the trigger with the
// picked item on top of it (`item-aligned`), opens instantly with no
// animation and closes with a short fade.
import * as SelectPrimitive from "@radix-ui/react-select";
import { cva, type VariantProps } from "class-variance-authority";
import { Check as IconCheckmark } from "pulsoicon-react/icons/check";
import { ChevronDown as IconChevronDown } from "pulsoicon-react/icons/chevron-down";
import { ChevronUp as IconChevronUp } from "pulsoicon-react/icons/chevron-up";
import { ChevronsUpDown as IconChevronUpDown } from "pulsoicon-react/icons/chevrons-up-down";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export function Select(props: ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />;
}

export function SelectGroup(
  props: ComponentProps<typeof SelectPrimitive.Group>,
) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

export function SelectValue(
  props: ComponentProps<typeof SelectPrimitive.Value>,
) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

// Sized like Input so the two line up in forms. Bordered, so no hover; it
// darkens while pressed and stays pressed while the list is open.
export const selectTriggerVariants = cva(
  "flex w-fit shrink-0 cursor-default items-center justify-between gap-2 rounded-md border border-zinc-700 bg-zinc-800 whitespace-nowrap text-zinc-100 outline-none focus-visible:ring-3 focus-visible:ring-iris-400 active:bg-zinc-700 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-red-500/60 data-placeholder:text-zinc-400 data-[state=open]:bg-zinc-700 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&>svg]:text-zinc-400 *:data-[slot=select-value]:truncate",
  {
    variants: {
      size: {
        sm: "h-6 pr-1 pl-1.5 text-[0.6875rem] [&>svg]:size-3.5",
        default: "h-7 pr-1.5 pl-2 text-[0.8125rem] [&>svg]:size-4",
        lg: "h-8 pr-2 pl-3 text-[0.8125rem] [&>svg]:size-4",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

export function SelectTrigger({
  className,
  size,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger> &
  VariantProps<typeof selectTriggerVariants>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(selectTriggerVariants({ size, className }))}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <IconChevronUpDown animated={false} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

export function SelectContent({
  className,
  children,
  position = "item-aligned",
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        className={cn(
          "relative z-50 max-h-(--radix-select-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-100 shadow-xl outline-none data-[state=closed]:animate-fade-out",
          position === "popper" &&
            "w-full min-w-(--radix-select-trigger-width) data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1",
          className,
        )}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport className="p-1">
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectLabel({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn(
        "py-1 pr-2 pl-8 text-[0.6875rem] font-semibold text-zinc-400",
        className,
      )}
      {...props}
    />
  );
}

// Rows sit inside the p-1 viewport, so rounded-lg (8px) - 4px = rounded-sm.
// The checkmark sits on the left, as in macOS pop-up menus.
export function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1 pr-2 pl-8 text-[0.8125rem] outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-zinc-700 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-zinc-400",
        className,
      )}
      {...props}
    >
      <span className="absolute left-2 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <IconCheckmark animated={false} className="text-zinc-100" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}

export function SelectSeparator({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("-mx-1 my-1 h-px bg-zinc-700", className)}
      {...props}
    />
  );
}

export function SelectScrollUpButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1 text-zinc-400",
        className,
      )}
      {...props}
    >
      <IconChevronUp animated={false} />
    </SelectPrimitive.ScrollUpButton>
  );
}

export function SelectScrollDownButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1 text-zinc-400",
        className,
      )}
      {...props}
    >
      <IconChevronDown animated={false} />
    </SelectPrimitive.ScrollDownButton>
  );
}
