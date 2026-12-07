import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/form/input";
import { BOARD_NAME_MAX } from "@/storage/board-doc";
import { useBoardStore } from "@/stores/board";

// Shows the board name and renames it in place. Enter and blur apply,
// Escape discards. An empty name is discarded.
export function BoardNameInput() {
  const { t } = useTranslation();
  const name = useBoardStore((s) => s.name);
  const rename = useBoardStore((s) => s.rename);
  // Text being typed; null while not editing, so the current name shows.
  const [draft, setDraft] = useState<string | null>(null);
  // Set by Escape so the blur that follows discards the draft.
  const cancelRef = useRef(false);

  const commit = () => {
    if (cancelRef.current || draft === null) return;
    const next = draft.trim();
    if (next && next !== name) rename(next);
  };

  return (
    <Input
      variant="ghost"
      aria-label={t("toolbar.boardName")}
      spellCheck={false}
      maxLength={BOARD_NAME_MAX}
      value={draft ?? name}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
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
      // Grows with the text up to max-w-60, like the old label.
      className="field-sizing-content w-auto max-w-35 min-w-12 truncate rounded-sm font-medium"
    />
  );
}
