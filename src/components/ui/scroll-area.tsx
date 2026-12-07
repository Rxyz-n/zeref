// Adapted from shadcn/ui ScrollArea, restyled with zinc + iris (dark only).
// Like macOS overlay scrollbars: a thin thumb that floats over the content,
// appears while hovering or scrolling and fades out after.
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area";
import type { ComponentProps, Ref } from "react";

import { cn } from "@/lib/cn";

// `orientation` is the way it scrolls. `viewportRef` gets the element that
// scrolls, e.g. to set its `scrollLeft`.
export function ScrollArea({
  className,
  children,
  orientation = "vertical",
  viewportRef,
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  orientation?: "vertical" | "horizontal";
  viewportRef?: Ref<HTMLDivElement>;
}) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        ref={viewportRef}
        data-slot="scroll-area-viewport"
        className="size-full rounded-[inherit] outline-none focus-visible:ring-3 focus-visible:ring-iris-400"
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar orientation={orientation} />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
}

// Enter uses a CSS transition (@starting-style). Exit uses a keyframe
// animation because Radix only delays unmounting for animations.
export function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        "flex touch-none p-0.5 select-none",
        "transition-opacity duration-150 ease-out data-[state=hidden]:animate-fade-out starting:opacity-0",
        orientation === "vertical" && "h-full w-2.5",
        orientation === "horizontal" && "h-2.5 flex-col",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-zinc-500 hover:bg-zinc-400"
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
}
