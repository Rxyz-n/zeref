// Adapted from shadcn/ui Dialog, restyled with zinc + iris (dark only).
// No corner close button: like macOS dialogs, close with Escape or a Cancel button.
import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

export function DialogTrigger(
  props: ComponentProps<typeof DialogPrimitive.Trigger>,
) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

export function DialogClose(
  props: ComponentProps<typeof DialogPrimitive.Close>,
) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

// Enter uses CSS transitions (@starting-style). Exit uses a keyframe animation because
// Radix only delays unmounting for animations, not transitions.
export function DialogContent({
  className,
  overlayClassName,
  onKeyDown,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  overlayClassName?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className={cn(
          "fixed inset-0 z-50 bg-zinc-950/70 transition-opacity duration-250 ease-out data-[state=closed]:animate-fade-out starting:opacity-0",
          overlayClassName,
        )}
      />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        // Keys pressed in the dialog stop here, so the board's shortcuts on
        // `window` don't act behind it (e.g. Delete removing the selection).
        // Default actions still run; Radix catches Escape earlier, on
        // `document` in the capture phase.
        onKeyDown={(e) => {
          onKeyDown?.(e);
          e.stopPropagation();
        }}
        className={cn(
          // Centered with auto margins, not translate(-50%): a half-pixel
          // offset makes the text snap when the scale transition ends.
          "fixed inset-0 z-50 m-auto grid h-fit w-full max-w-[calc(100%-2rem)] gap-4 rounded-xl border border-zinc-700 bg-zinc-800 p-6 text-zinc-100 shadow-2xl outline-none sm:max-w-md",
          "transition-[opacity,scale] duration-250 ease-out data-[state=closed]:animate-dialog-out starting:scale-96 starting:opacity-0",
          "motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:starting:scale-100",
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

// Default (filled iris) button goes last so it sits rightmost, Cancel to its left.
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex justify-end gap-2", className)}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-[1.375rem] font-semibold", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-[0.8125rem] text-zinc-400", className)}
      {...props}
    />
  );
}
