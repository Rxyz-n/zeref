import { Download as IconDownload } from "pulsoicon-react/icons/download";
import { Ellipsis as IconMore } from "pulsoicon-react/icons/ellipsis";
import { Pencil as IconEdit } from "pulsoicon-react/icons/pencil";
import { Trash as IconDelete } from "pulsoicon-react/icons/trash";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/overlay/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/overlay/dropdown-menu";
import { Button } from "@/components/ui/button";
import { exportBoard } from "@/components/widget/board-file";
import { EditBoardDialog } from "@/components/widget/home/edit-board-dialog";
import { formatTimeAgo } from "@/lib/time";
import { deleteBoard, loadThumbnail } from "@/storage/boards";
import type { BoardMeta } from "@/storage/db";

export interface BoardCardProps {
  board: BoardMeta;
}

// A board in the home page's list: thumbnail, name, when it was edited and
// how many items it has. Opens the board; its menu edits it, exports it as
// a .zeref file, or deletes it after asking.
export function BoardCard({ board }: BoardCardProps) {
  const { t, i18n } = useTranslation();
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Loads the thumbnail again each time it is made.
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    void loadThumbnail(board.id).then((thumb) => {
      if (cancelled || !thumb) return;
      url = URL.createObjectURL(thumb);
      setThumbUrl(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setThumbUrl(null);
    };
  }, [board.id, board.thumbUpdatedAt]);

  return (
    <div className="relative overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800">
      <Link
        to={`/board/${board.id}`}
        className="block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-iris-400"
      >
        <div className="aspect-4/3 bg-zinc-900">
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt=""
              draggable={false}
              className="size-full object-contain"
            />
          )}
        </div>
        <div className="py-2 pr-10 pl-3">
          <div className="truncate text-[0.8125rem] font-medium text-zinc-100">
            {board.name}
          </div>
          <div className="truncate text-[0.6875rem] text-zinc-400">
            {t("home.edited", {
              time: formatTimeAgo(board.updatedAt, i18n.language),
            })}
            {" · "}
            {t("home.itemCount", { count: board.itemCount })}
          </div>
        </div>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            tone="secondary"
            size="icon"
            aria-label={t("home.boardOptions")}
            className="absolute right-2 bottom-2.5"
          >
            <IconMore />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <IconEdit animated={false} className="size-4 p-px" />
            {t("home.edit")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void exportBoard(board.id, board.name)}
          >
            <IconDownload animated={false} />
            {t("boardFile.export")}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setConfirming(true)}
          >
            <IconDelete animated={false} />
            {t("home.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditBoardDialog board={board} open={editing} onOpenChange={setEditing} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("home.deleteTitle", { name: board.name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("home.deleteDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("home.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="solid"
              tone="destructive"
              onClick={() => void deleteBoard(board.id)}
            >
              {t("home.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
