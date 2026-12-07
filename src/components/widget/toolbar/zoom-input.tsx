import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/form/input";
import { useBoardStore } from "@/stores/board";

// Shows the zoom percent and lets the user type a new one. Enter applies and
// keeps editing, blur applies, Escape discards.
export function ZoomInput() {
  const { t } = useTranslation();
  const zoom = useBoardStore((s) => s.zoom);
  const canvas = useBoardStore((s) => s.canvas);
  // Text being typed; null while not editing, so the live zoom shows.
  const [draft, setDraft] = useState<string | null>(null);
  // Set by Escape so the blur that follows discards the draft.
  const cancelRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // While the field is focused but not being edited (e.g. after Enter), keep
  // its value selected so the next zoom can be typed right away. Re-runs when
  // the new zoom arrives from the canvas a frame later.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (draft === null && input && input === document.activeElement) {
      input.select();
    }
  }, [zoom, draft]);

  const commit = () => {
    if (cancelRef.current || draft === null) return;
    // Accepts "150", "150%" or "12.5".
    const percent = Number.parseFloat(draft.replace("%", ""));
    if (Number.isFinite(percent) && percent > 0) canvas?.setZoom(percent / 100);
  };

  return (
    <Input
      ref={inputRef}
      variant="ghost"
      inputMode="decimal"
      aria-label={t("toolbar.zoomLevel")}
      value={draft ?? `${Math.round(zoom * 100)}%`}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onKeyDown={(e) => {
        // Enter applies the zoom and keeps editing.
        if (e.key === "Enter") {
          commit();
          setDraft(null);
        }
        if (e.key === "Escape") {
          cancelRef.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        commit();
        cancelRef.current = false;
        setDraft(null);
      }}
      className="w-12 rounded-sm px-1 text-center font-mono text-xs tabular-nums"
    />
  );
}
