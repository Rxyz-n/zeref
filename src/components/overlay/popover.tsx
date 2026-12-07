// Adapted from shadcn/ui Popover, restyled with zinc + iris (dark only).
// Like macOS popovers: fade in with a slight scale from the trigger, close
// with a short fade.
import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export function Popover(props: ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

export function PopoverTrigger(
  props: ComponentProps<typeof PopoverPrimitive.Trigger>,
) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

// Positions the popover by this element instead of a trigger, e.g. one
// opened on hover by a button that does something else on click.
export function PopoverAnchor(
  props: ComponentProps<typeof PopoverPrimitive.Anchor>,
) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

// Enter uses CSS transitions (@starting-style). Exit uses a keyframe animation
// because Radix only delays unmounting for animations, not transitions.
// `container` is the element to portal into, `document.body` by default; e.g.
// a scaled one, for the popover to scale with it.
export function PopoverContent({
  className,
  align = "center",
  sideOffset = 8,
  container,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content> &
  Pick<ComponentProps<typeof PopoverPrimitive.Portal>, "container">) {
  return (
    <PopoverPrimitive.Portal container={container}>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-64 rounded-lg border border-zinc-700 bg-zinc-800 p-3 text-[0.8125rem] text-zinc-100 shadow-xl outline-none",
          "origin-(--radix-popover-content-transform-origin) transition-[opacity,scale] duration-150 ease-out data-[state=closed]:animate-popover-out starting:scale-95 starting:opacity-0",
          "motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:starting:scale-100",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
