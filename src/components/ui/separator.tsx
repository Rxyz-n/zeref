// Adapted from shadcn/ui Separator, without @radix-ui/react-separator:
// it only sets the role and aria-orientation, which a few lines cover.
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type SeparatorProps = ComponentProps<"div"> & {
  orientation?: "horizontal" | "vertical";
  // Purely visual by default, hidden from assistive tech. Set false when the
  // line separates meaningful groups that screen readers should announce.
  decorative?: boolean;
};

export function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: SeparatorProps) {
  return (
    <div
      data-slot="separator"
      data-orientation={orientation}
      role={decorative ? "none" : "separator"}
      // Horizontal is the ARIA default, so only vertical needs announcing.
      aria-orientation={
        !decorative && orientation === "vertical" ? "vertical" : undefined
      }
      className={cn(
        // Hairline in the border color, matching menu separators.
        "shrink-0 bg-zinc-700",
        orientation === "horizontal" ? "h-px w-full" : "w-px self-stretch",
        className,
      )}
      {...props}
    />
  );
}
