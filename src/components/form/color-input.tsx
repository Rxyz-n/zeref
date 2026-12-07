// Native color picker as a small swatch of `value`, in a 28px control.
import { useEffect, useRef, type ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type ColorInputProps = Omit<
  ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange"
> & {
  // A "#rrggbb" color.
  value: string;
  // `merge` is set on the changes of one opening of the picker but its
  // first, so the caller can fold them into the first's undo step.
  onValueChange: (value: string, merge: boolean) => void;
};

// Dragging in the picker fires input on every pointer move, and the picker
// is drawn on this page's main thread, so onValueChange runs at most once
// per frame. Uncontrolled, or React would write the older value back into
// the input after each event: a new `value` shows only while it isn't
// focused, so not while its picker is open. Key it by what it edits so it
// starts over when that changes.
export function ColorInput({
  value,
  onValueChange,
  className,
  ...props
}: ColorInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  // Pending update.
  const frame = useRef(0);
  // Whether the picker changed the color since it was opened.
  const picked = useRef(false);

  useEffect(() => {
    const input = ref.current!;
    if (document.activeElement !== input) input.value = value;
  }, [value]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <input
      ref={ref}
      type="color"
      defaultValue={value}
      // Opens the picker, by pointer or key.
      onClick={() => (picked.current = false)}
      onChange={(e) => {
        const color = e.currentTarget.value;
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => {
          onValueChange(color, picked.current);
          picked.current = true;
        });
      }}
      className={cn(
        // 28px hit area around a 16px swatch, with a hover background as a
        // borderless control.
        "size-7 shrink-0 cursor-default rounded-sm border-none bg-transparent p-1.5 outline-none hover:bg-zinc-700 focus-visible:ring-3 focus-visible:ring-iris-400 [&::-moz-color-swatch]:rounded-xs [&::-moz-color-swatch]:border [&::-moz-color-swatch]:border-zinc-600 [&::-webkit-color-swatch]:rounded-xs [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-zinc-600 [&::-webkit-color-swatch-wrapper]:p-0",
        className,
      )}
      {...props}
    />
  );
}
