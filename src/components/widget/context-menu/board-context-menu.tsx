import { useTranslation } from "react-i18next";

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@/components/overlay/context-menu";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { selectCanArrange, useBoardStore } from "@/stores/board";

export interface BoardContextMenuProps {
  // Where the menu was opened, in client coordinates.
  at: { x: number; y: number };
  // Opens the file picker; the files are added at `at`.
  onUploadFile: () => void;
}

// Rows of the right-click menu on empty space. Goes inside
// CanvasContextMenu's content.
export function BoardContextMenu({ at, onUploadFile }: BoardContextMenuProps) {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const canArrange = useBoardStore(selectCanArrange);
  const canUndo = useBoardStore((s) => s.canUndo);
  const canRedo = useBoardStore((s) => s.canRedo);
  const canPaste = useBoardStore((s) => s.canPaste);
  const toggleFlip = useBoardStore((s) => s.toggleFlip);

  return (
    <>
      {/* Pastes where the menu was opened, not where the pointer is now. */}
      <ContextMenuItem disabled={!canPaste} onSelect={() => canvas?.paste(at)}>
        {t("toolbar.pasteHere")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.paste)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={onUploadFile}>
        {t("toolbar.uploadFile")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.uploadFile)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => canvas?.selectAll()}>
        {t("toolbar.selectAll")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.selectAll)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!canArrange}
        onSelect={() => canvas?.arrange()}
      >
        {t("toolbar.arrange")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.arrange)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.fitToScreen()}>
        {t("toolbar.zoomToFit")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.zoomToFit)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={toggleFlip}>
        {t("toolbar.flipCanvas")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.flipCanvas)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.toggleGrayscale()}>
        {t("toolbar.grayscale")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.grayscale)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!canUndo} onSelect={() => canvas?.undo()}>
        {t("toolbar.undo")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.undo)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled={!canRedo} onSelect={() => canvas?.redo()}>
        {t("toolbar.redo")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.redo)}
        </ContextMenuShortcut>
      </ContextMenuItem>
    </>
  );
}
