// Whole-number text field built on Input. Typing edits a draft; Enter or blur
// applies it clamped to [min, max], and invalid input reverts. ↑ and ↓ step
// the draft by 1, or 10 with Shift. As in Figma, dragging dragHandle left or
// right changes it by 1 per px, or 10 with Shift, applying each step; a click
// without a drag focuses it. A press on a button in dragHandle is the
// button's. onKeyDown and onBlur run after its own.
// With asChild, the behavior goes on the child input instead, e.g. an
// InputGroupInput.
import { Slot } from "@radix-ui/react-slot";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from "react";

import { cn } from "@/lib/cn";

import { Input, type InputProps } from "./input";

// Screen px a press on dragHandle moves before it drags.
const DRAG_THRESHOLD = 3;

export type NumberInputProps = Omit<
  InputProps,
  "type" | "value" | "defaultValue" | "min" | "max" | "onChange" | "onFocus"
> & {
  value: number;
  min: number;
  max: number;
  // Called with the whole number, clamped to [min, max]: typed, or each
  // step of a drag on dragHandle. `merge` is set on a drag's steps but its
  // first, so the caller can fold them into the first's undo step, and
  // each drag is one.
  onValueChange: (value: number, merge: boolean) => void;
  asChild?: boolean;
  // Element whose drag changes the value, e.g. an icon or unit beside it;
  // the caller gives it its cursor.
  dragHandle?: RefObject<HTMLElement | null>;
};

export function NumberInput({
  value,
  min,
  max,
  onValueChange,
  className,
  asChild = false,
  dragHandle,
  onKeyDown,
  onBlur,
  ...props
}: NumberInputProps) {
  const Comp = asChild ? Slot : Input;
  const ref = useRef<HTMLInputElement>(null);
  // Text being typed; null while not editing, so the live value shows.
  const [draft, setDraft] = useState<string | null>(null);

  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  // The draft as a whole number; NaN when it is not one.
  const typed = () => Math.round(Number.parseFloat(draft ?? ""));

  const commit = () => {
    if (draft === null) return;
    if (Number.isFinite(typed())) onValueChange(clamp(typed()), false);
    setDraft(null);
  };

  // A drag on dragHandle: where it starts, the draft while editing, and its
  // bounds.
  const dragStart = useEffectEvent(() => ({
    from:
      document.activeElement === ref.current && Number.isFinite(typed())
        ? typed()
        : value,
    min,
    max,
  }));
  // Applies a step of it; shown as the draft while editing, as the caller
  // may apply it only on blur.
  const dragStep = useEffectEvent((next: number, merge: boolean) => {
    if (document.activeElement === ref.current) setDraft(String(next));
    onValueChange(next, merge);
  });

  useEffect(() => {
    const input = ref.current!;
    const handle = dragHandle?.current;
    if (!handle) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const onButton = (e: Event) => !!(e.target as Element).closest("button");
    // Keeps the focus where it is, and selects no text.
    handle.addEventListener(
      "mousedown",
      (e) => {
        if (!onButton(e)) e.preventDefault();
      },
      { signal },
    );
    handle.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || onButton(e)) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const { from, min, max } = dragStart();
        let dragged = false;
        // Whether a step was applied yet.
        let stepped = false;
        // Unrounded, so slow drags add up.
        let at = from;
        let shown = from;
        let lastX = e.clientX;
        const drag = new AbortController();
        handle.addEventListener(
          "pointermove",
          (e) => {
            if (!dragged) {
              if (Math.abs(e.clientX - lastX) <= DRAG_THRESHOLD) return;
              dragged = true;
            }
            const step = e.shiftKey ? 10 : 1;
            at = Math.min(max, Math.max(min, at + (e.clientX - lastX) * step));
            lastX = e.clientX;
            const next = Math.round(at);
            if (next === shown) return;
            dragStep(next, stepped);
            shown = next;
            stepped = true;
          },
          { signal: drag.signal },
        );
        const end = (e: PointerEvent) => {
          drag.abort();
          if (!dragged && e.type === "pointerup") input.focus();
        };
        handle.addEventListener("pointerup", end, { signal: drag.signal });
        handle.addEventListener("pointercancel", end, { signal: drag.signal });
      },
      { signal },
    );
    return () => listeners.abort();
  }, [dragHandle]);

  return (
    <Comp
      ref={ref}
      inputMode="numeric"
      value={draft ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          // Keeps the caret from jumping to the start or end.
          e.preventDefault();
          const from = Number.isFinite(typed()) ? typed() : value;
          const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
          setDraft(String(clamp(from + step)));
        }
        onKeyDown?.(e);
      }}
      onBlur={(e) => {
        commit();
        onBlur?.(e);
      }}
      className={cn("text-right font-mono tabular-nums", className)}
      {...props}
    />
  );
}
