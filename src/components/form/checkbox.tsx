// macOS-style checkbox (zinc + iris, dark only). Built on a native input, so
// keyboard, forms and <label> work without a Radix dependency.
import { Check as IconCheckmark } from "pulsoicon-react/icons/check";
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type CheckboxProps = Omit<ComponentProps<"input">, "type">;

export function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <span
      data-slot="checkbox"
      className={cn("relative inline-flex size-4 shrink-0", className)}
    >
      {/* Invisible input over a 28px hit area around the 16px box. */}
      <input
        type="checkbox"
        className="peer absolute -inset-1.5 cursor-default opacity-0 disabled:pointer-events-none"
        {...props}
      />
      {/* Instant color changes only: no transition, the box doesn't move. */}
      <span className="pointer-events-none flex size-full items-center justify-center rounded-sm border border-zinc-600 bg-zinc-900 text-iris-50 peer-checked:border-iris-600 peer-checked:bg-iris-600 peer-focus-visible:ring-3 peer-focus-visible:ring-iris-400 peer-active:bg-zinc-800 peer-checked:peer-active:border-iris-700 peer-checked:peer-active:bg-iris-700 peer-disabled:opacity-50 peer-aria-invalid:ring-2 peer-aria-invalid:ring-red-500/60 [&>svg]:invisible peer-checked:[&>svg]:visible">
        <IconCheckmark className="size-3" />
      </span>
    </span>
  );
}
