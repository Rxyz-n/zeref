import { Eye as IconEye } from "pulsoicon-react/icons/eye";
import { Menu as IconNavigation } from "pulsoicon-react/icons/menu";
import { Pencil as IconPen } from "pulsoicon-react/icons/pencil";
import { Plus as IconAdd } from "pulsoicon-react/icons/plus";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/overlay/dropdown-menu";
import { exportBoard } from "@/components/widget/board-file";
import { UploadUrlDialog } from "@/components/widget/upload/upload-url-dialog";
import { isMiniSupported } from "@/lib/mini-window";
import { formatShortcut, matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import {
  selectCanArrange,
  selectCanLayout,
  selectHasSelectedGroup,
  useBoardStore,
} from "@/stores/board";

import { ToolbarButton } from "./toolbar-button";

export interface BoardMenuProps {
  // Called with the image files the user picked.
  onUploadFiles: (files: File[]) => void;
}

// Main menu at the start of the toolbar.
export function BoardMenu({ onUploadFiles }: BoardMenuProps) {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const canArrange = useBoardStore(selectCanArrange);
  const canLayout = useBoardStore(selectCanLayout);
  const hasSelectedGroup = useBoardStore(selectHasSelectedGroup);
  const canUndo = useBoardStore((s) => s.canUndo);
  const canRedo = useBoardStore((s) => s.canRedo);
  const selectedCount = useBoardStore((s) => s.selectedCount);
  const hasSelection = selectedCount > 0;
  const toggleHierarchy = useBoardStore((s) => s.toggleHierarchy);
  const toggleMini = useBoardStore((s) => s.toggleMini);
  const boardId = useBoardStore((s) => s.boardId);
  const name = useBoardStore((s) => s.name);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [urlDialogOpen, setUrlDialogOpen] = useState(false);

  // Opens the file picker, overriding the browser's Open File.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SHORTCUTS.uploadFile)) return;
      e.preventDefault();
      if (e.repeat) return;
      fileInputRef.current?.click();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ToolbarButton tooltip={t("toolbar.mainMenu")}>
            <IconNavigation animated={false} />
          </ToolbarButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8}>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <IconAdd animated={false} />
              {t("toolbar.file")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                {t("toolbar.uploadFile")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.uploadFile)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setUrlDialogOpen(true)}>
                {t("toolbar.uploadFromUrl")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!boardId}
                onSelect={() => boardId && void exportBoard(boardId, name)}
              >
                {t("boardFile.export")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <IconPen animated={false} className="size-4 p-px" />
              {t("toolbar.edit")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem
                disabled={!canUndo}
                onSelect={() => canvas?.undo()}
              >
                {t("toolbar.undo")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.undo)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canRedo}
                onSelect={() => canvas?.redo()}
              >
                {t("toolbar.redo")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.redo)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!hasSelection}
                onSelect={() => canvas?.copy()}
              >
                {t("toolbar.copy")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.copy)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.paste()}>
                {t("toolbar.paste")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.paste)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!hasSelection}
                onSelect={() => canvas?.duplicate()}
              >
                {t("toolbar.duplicate")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.duplicate)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!hasSelection}
                onSelect={() => canvas?.deleteSelected()}
              >
                {t("toolbar.delete")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.delete)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!hasSelection}
                onSelect={() => canvas?.groupSelection()}
              >
                {t("toolbar.group")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.group)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canLayout}
                onSelect={() => canvas?.layoutSelection()}
              >
                {t("toolbar.layoutGroup")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.layoutGroup)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              {/* Only with a group to ungroup. */}
              {hasSelectedGroup && (
                <DropdownMenuItem onSelect={() => canvas?.ungroupSelection()}>
                  {t("toolbar.ungroup")}
                  <DropdownMenuShortcut>
                    {formatShortcut(SHORTCUTS.ungroup)}
                  </DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canArrange}
                onSelect={() => canvas?.arrange()}
              >
                {t("toolbar.arrange")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.arrange)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canArrange}
                onSelect={() => canvas?.arrange(true)}
              >
                {t("toolbar.arrangeTight")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.arrangeTight)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              {/* Needs at least 2 selected images. */}
              <DropdownMenuItem
                disabled={selectedCount < 2}
                onSelect={() => canvas?.matchHeight()}
              >
                {t("toolbar.matchHeight")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.matchHeight)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => canvas?.selectAll()}>
                {t("toolbar.selectAll")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.selectAll)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.selectAll("image")}>
                {t("toolbar.selectAllImages")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.selectAll("video")}>
                {t("toolbar.selectAllVideos")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.selectAll("gif")}>
                {t("toolbar.selectAllGifs")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.selectAll("text")}>
                {t("toolbar.selectAllTexts")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <IconEye animated={false} />
              {t("toolbar.view")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onSelect={() => canvas?.zoomIn()}>
                {t("toolbar.zoomIn")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.zoomIn)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.zoomOut()}>
                {t("toolbar.zoomOut")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.zoomOut)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.zoomTo100()}>
                {t("toolbar.zoomTo100")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.zoomTo100)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.fitToScreen()}>
                {t("toolbar.zoomToFit")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.zoomToFit)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => canvas?.fitSelection()}>
                {t("toolbar.zoomToSelection")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.zoomToSelection)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={toggleHierarchy}>
                {t("board.hierarchy")}
                <DropdownMenuShortcut>
                  {formatShortcut(SHORTCUTS.toggleHierarchy)}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              {isMiniSupported && (
                <DropdownMenuItem onSelect={toggleMini}>
                  {t("toolbar.miniMode")}
                  <DropdownMenuShortcut>
                    {formatShortcut(SHORTCUTS.miniMode)}
                  </DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          // Reset so picking the same file again still fires `change`.
          e.currentTarget.value = "";
          if (files.length) onUploadFiles(files);
        }}
      />
      <UploadUrlDialog open={urlDialogOpen} onOpenChange={setUrlDialogOpen} />
    </>
  );
}
