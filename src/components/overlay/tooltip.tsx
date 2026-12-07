// Adapted from shadcn/ui Tooltip, restyled with zinc + iris (dark only).
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export function TooltipProvider({
  delayDuration = 500,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />;
}

export function Tooltip(props: ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

export function TooltipTrigger(
  props: ComponentProps<typeof TooltipPrimitive.Trigger>,
) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

export type TooltipContentProps = ComponentProps<
  typeof TooltipPrimitive.Content
> & {
  // Keyboard shortcut shown after the label, e.g. "Ctrl K" or "⌘K".
  shortcut?: string;
};

export function TooltipContent({
  className,
  sideOffset = 6,
  shortcut,
  children,
  ...props
}: TooltipContentProps) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 select-none",
          // Fade + slight scale from the trigger on the first open. Once one tooltip
          // is open, neighbours ("instant-open") appear with no animation.
          "origin-(--radix-tooltip-content-transform-origin) transition-[opacity,scale] duration-125 ease-out data-[state=instant-open]:transition-none starting:scale-97 starting:opacity-0 motion-reduce:starting:scale-100",
          className,
        )}
        {...props}
      >
        {children}
        {shortcut && (
          <span className="text-[0.6875rem] text-zinc-400">{shortcut}</span>
        )}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}
