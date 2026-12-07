// Adapted from shadcn/ui Progress, without @radix-ui/react-progress:
// it only sets the progressbar role and ARIA values, which a few lines cover.
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type ProgressProps = ComponentProps<"div"> & {
  // 0–100.
  value: number;
};

export function Progress({ className, value, ...props }: ProgressProps) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      data-slot="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn(
        "relative h-1 w-full overflow-hidden rounded-full bg-zinc-700",
        className,
      )}
      {...props}
    >
      {/* Slides in from the left. A transition, not keyframes, so a new
          value retargets from wherever the bar is now. Reduce Motion jumps. */}
      <div
        data-slot="progress-indicator"
        className="h-full w-full rounded-full bg-iris-400 transition-transform duration-200 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(-${100 - clamped}%)` }}
      />
    </div>
  );
}
