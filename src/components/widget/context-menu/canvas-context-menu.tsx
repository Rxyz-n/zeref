import { useRef, useState, type ReactNode } from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/overlay/context-menu";
import { useBoardStore } from "@/stores/board";

import { BoardContextMenu } from "./board-context-menu";
import { ItemContextMenu } from "./item-context-menu";

export interface CanvasContextMenuProps {
  // The board's host element; right-clicking it opens the menu.
  children: ReactNode;
  // Files picked with Upload File, to add where the menu was opened.
  onUploadFiles: (files: File[], at: { x: number; y: number }) => void;
}

// Right-click menu of the canvas. Items are drawn by Pixi, not the DOM, so
// one trigger covers the whole host and the canvas tells which menu to show:
// the selection's when an item is under the pointer, the board's otherwise.
export function CanvasContextMenu({
  children,
  onUploadFiles,
}: CanvasContextMenuProps) {
  const canvas = useBoardStore((s) => s.canvas);
  // Where the menu was opened, in client coordinates, and whether it is for
  // the selection.
  const [target, setTarget] = useState({ at: { x: 0, y: 0 }, onItem: false });
  // Outside the menu content, which unmounts on close, before a file is
  // picked.
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Runs once the menu has closed and let go of focus.
  const afterCloseRef = useRef<(() => void) | null>(null);

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          asChild
          onContextMenu={(e) => {
            const at = { x: e.clientX, y: e.clientY };
            setTarget({ at, onItem: canvas?.selectAt(at) ?? false });
          }}
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent
          // The board takes no focus to return to. "Edit Text" focuses the
          // text's field only now: while open, the menu traps focus.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            afterCloseRef.current?.();
            afterCloseRef.current = null;
          }}
        >
          {target.onItem ? (
            <ItemContextMenu
              at={target.at}
              onAfterClose={(action) => (afterCloseRef.current = action)}
            />
          ) : (
            <BoardContextMenu
              at={target.at}
              onUploadFile={() => fileInputRef.current?.click()}
            />
          )}
        </ContextMenuContent>
      </ContextMenu>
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
          if (files.length) onUploadFiles(files, target.at);
        }}
      />
    </>
  );
}
