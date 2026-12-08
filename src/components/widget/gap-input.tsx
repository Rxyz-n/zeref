import { SeparatorHorizontal as IconGapY } from "pulsoicon-react/icons/separator-horizontal";
import { SeparatorVertical as IconGapX } from "pulsoicon-react/icons/separator-vertical";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { GROUP_FIELD_MAX } from "@/canvas/groups";
import { NumberField } from "@/components/form/number-field";
import { useBoardStore } from "@/stores/board";

// A layout group's gap input mode: a field above the clicked gap, for the
// gaps along its axis, focused on open. Enter or blur applies the gap and closes it; Escape closes it
// without applying.
export function GapInput() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const gapInput = useBoardStore((s) => s.gapInput);
  // Last typed gap; null while nothing was typed. Both refs reset on blur,
  // which ends every opening.
  const typedRef = useRef<number | null>(null);
  // Set by Escape so the blur that follows doesn't apply.
  const cancelRef = useRef(false);

  if (!gapInput) return null;
  return createPortal(
    <NumberField
      size="sm"
      // No focus ring: it stands out over the board, and the field is
      // focused for as long as it shows.
      className="w-14 shadow-lg shadow-zinc-950/80 has-[[data-slot=input-group-control]:focus]:ring-0"
      autoFocus
      aria-label={t(
        gapInput.axis === "x" ? "board.layoutGapX" : "board.layoutGapY",
      )}
      value={gapInput.gap}
      min={0}
      max={GROUP_FIELD_MAX}
      onValueChange={(value) => (typedRef.current = value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelRef.current = true;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      onBlur={() => {
        const typed = cancelRef.current ? null : typedRef.current;
        typedRef.current = null;
        cancelRef.current = false;
        canvas?.closeGapInput(typed ?? undefined);
      }}
      addon={
        gapInput.axis === "x" ? (
          <IconGapX animated={false} />
        ) : (
          <IconGapY animated={false} />
        )
      }
    />,
    gapInput.anchor,
  );
}
