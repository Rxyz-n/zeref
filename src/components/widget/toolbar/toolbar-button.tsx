import { useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/overlay/tooltip";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export interface ToolbarButtonProps extends Omit<
  ButtonProps,
  "variant" | "size"
> {
  // Label shown in the tooltip, also used as the button's `aria-label`.
  tooltip: string;
  // Keyboard shortcut shown after the tooltip label, e.g. "Ctrl '" or "⌘'".
  shortcut?: string;
  // On state, e.g. the grid is shown: iris icon and tinted background. Pair
  // it with the `-filled` icon. Real toggles also need `aria-pressed`.
  active?: boolean;
}

// Icon button styled for the toolbar's zinc-800 surface, with a tooltip.
export function ToolbarButton({
  tooltip,
  shortcut,
  active,
  className,
  ...props
}: ToolbarButtonProps) {
  const [open, setOpen] = useState(false);
  // Set by a menu or popover trigger wrapping this button. Hide the tooltip
  // while its menu or popover is open.
  const menuOpen =
    (props as { "data-state"?: string })["data-state"] === "open";

  return (
    <Tooltip open={open && !menuOpen} onOpenChange={setOpen}>
      <TooltipTrigger
        asChild
        // Hover only, like macOS help tags. Otherwise the tooltip pops up
        // when a closing menu returns focus to its trigger.
        onFocus={(e) => e.preventDefault()}
        // Menu triggers cancel pointerdown, which skips Radix's own close.
        onPointerDown={() => setOpen(false)}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label={tooltip}
          className={cn(
            // `data-[state=open]` keeps a menu or popover trigger highlighted
            // while it is open.
            "rounded-sm hover:bg-zinc-700 active:bg-zinc-600 data-[state=open]:bg-zinc-700",
            active &&
              "bg-iris-500/15 text-iris-400 hover:bg-iris-500/25 active:bg-iris-500/35 data-[state=open]:bg-iris-500/25",
            className,
          )}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent shortcut={shortcut}>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
