import { useTranslation } from "react-i18next";

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@/components/overlay/context-menu";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import {
  selectCanArrange,
  selectCanLayout,
  selectHasSelectedGroup,
  useBoardStore,
} from "@/stores/board";

export interface ItemContextMenuProps {
  // Where the menu was opened, in client coordinates; none off the board
  // (e.g. the layers panel).
  at?: { x: number; y: number };
  // Runs `action` once the menu has closed and let go of focus.
  onAfterClose: (action: () => void) => void;
}

// Rows of the right-click menu on an item; they act on the selection, which
// the right-click has already set. Goes inside CanvasContextMenu's content
// and the layers panel's.
export function ItemContextMenu({ at, onAfterClose }: ItemContextMenuProps) {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const canArrange = useBoardStore(selectCanArrange);
  const canLayout = useBoardStore(selectCanLayout);
  const hasSelectedGroup = useBoardStore(selectHasSelectedGroup);
  const selectedCount = useBoardStore((s) => s.selectedCount);
  const selectedText = useBoardStore((s) => s.selectedText);

  return (
    <>
      {selectedText && (
        <>
          {/* The text's field takes focus, which the open menu would trap. */}
          <ContextMenuItem
            onSelect={() => onAfterClose(() => canvas?.editText())}
          >
            {t("toolbar.editText")}
            <ContextMenuShortcut>
              {formatShortcut(SHORTCUTS.editText)}
            </ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onSelect={() => canvas?.copy()}>
        {t("toolbar.copy")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.copy)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      {/* Pastes where the menu was opened, not where the pointer is now;
        off the board, at the view's center. */}
      <ContextMenuItem onSelect={() => canvas?.paste(at)}>
        {t("toolbar.paste")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.paste)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.duplicate()}>
        {t("toolbar.duplicate")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.duplicate)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.deleteSelected()}>
        {t("toolbar.delete")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.delete)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => canvas?.bringToFront()}>
        {t("toolbar.bringToFront")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.bringToFront)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.sendToBack()}>
        {t("toolbar.sendToBack")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.sendToBack)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => canvas?.groupSelection()}>
        {t("toolbar.group")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.group)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!canLayout}
        onSelect={() => canvas?.layoutSelection()}
      >
        {t("toolbar.layoutGroup")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.layoutGroup)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      {/* Only with a group to ungroup. */}
      {hasSelectedGroup && (
        <ContextMenuItem onSelect={() => canvas?.ungroupSelection()}>
          {t("toolbar.ungroup")}
          <ContextMenuShortcut>
            {formatShortcut(SHORTCUTS.ungroup)}
          </ContextMenuShortcut>
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        disabled={!canArrange}
        onSelect={() => canvas?.arrange()}
      >
        {t("toolbar.arrange")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.arrange)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!canArrange}
        onSelect={() => canvas?.arrange(true)}
      >
        {t("toolbar.arrangeTight")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.arrangeTight)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      {/* Needs at least 2 selected images. */}
      <ContextMenuItem
        disabled={selectedCount < 2}
        onSelect={() => canvas?.matchHeight(at)}
      >
        {t("toolbar.matchHeight")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.matchHeight)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => canvas?.flipSelection()}>
        {t("toolbar.flipHorizontal")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.flipSelection)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.flipSelection(true)}>
        {t("toolbar.flipVertical")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.flipSelectionVertical)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.toggleGrayscale()}>
        {t("toolbar.grayscale")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.grayscale)}
        </ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => canvas?.resetSelected()}>
        {t("toolbar.resetToDefault")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => canvas?.fitSelection()}>
        {t("toolbar.zoomToSelection")}
        <ContextMenuShortcut>
          {formatShortcut(SHORTCUTS.zoomToSelection)}
        </ContextMenuShortcut>
      </ContextMenuItem>
    </>
  );
}
