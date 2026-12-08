// Adapted from shadcn/ui AlertDialog, restyled with zinc + iris (dark only).
// Styling and motion match Dialog. Unlike Dialog, it does not close on outside click,
// and focus starts on Cancel so Return never triggers a destructive action by accident.
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import type { ComponentProps } from "react";

import {
  buttonVariants,
  type ButtonVariantProps,
} from "@/components/ui/button";
import { cn } from "@/lib/cn";

export function AlertDialog(
  props: ComponentProps<typeof AlertDialogPrimitive.Root>,
) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

export function AlertDialogTrigger(
  props: ComponentProps<typeof AlertDialogPrimitive.Trigger>,
) {
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  );
}

// Enter uses CSS transitions (@starting-style). Exit uses a keyframe animation because
// Radix only delays unmounting for animations, not transitions.
export function AlertDialogContent({
  className,
  onKeyDown,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay
        data-slot="alert-dialog-overlay"
        className="fixed inset-0 z-50 bg-zinc-950/70 transition-opacity duration-250 ease-out data-[state=closed]:animate-fade-out starting:opacity-0"
      />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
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
          "fixed inset-0 z-50 m-auto grid h-fit w-full max-w-[calc(100%-2rem)] gap-4 rounded-xl border border-zinc-700 bg-zinc-800 p-5 text-zinc-100 shadow-2xl outline-none sm:max-w-md",
          "transition-[opacity,scale] duration-250 ease-out data-[state=closed]:animate-dialog-out starting:scale-96 starting:opacity-0",
          "motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:starting:scale-100",
          className,
        )}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}

export function AlertDialogHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

// Put Cancel first and the confirming action last so it sits rightmost.
export function AlertDialogFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn("flex justify-end gap-2", className)}
      {...props}
    />
  );
}

export function AlertDialogTitle({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn("text-[1.375rem] font-semibold", className)}
      {...props}
    />
  );
}

export function AlertDialogDescription({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-[0.8125rem] text-zinc-400", className)}
      {...props}
    />
  );
}

export function AlertDialogAction({
  className,
  variant,
  tone,
  size = "lg",
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Action> & ButtonVariantProps) {
  return (
    <AlertDialogPrimitive.Action
      data-slot="alert-dialog-action"
      className={cn(buttonVariants({ variant, tone, size }), className)}
      {...props}
    />
  );
}

export function AlertDialogCancel({
  className,
  variant = "ghost",
  tone,
  size = "lg",
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Cancel> & ButtonVariantProps) {
  return (
    <AlertDialogPrimitive.Cancel
      data-slot="alert-dialog-cancel"
      className={cn(buttonVariants({ variant, tone, size }), className)}
      {...props}
    />
  );
}
